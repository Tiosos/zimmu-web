import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  assessProductionRelease,
  packetSourceSha256,
  type ProductionReleaseRecord,
} from './productionReleaseAssessment'
import {
  isReadable,
  sha256Hex,
  type ProductionRelease,
  type ReleaseEntry,
  type AttachContractRefusal,
  type RecordRefusal,
  type RecordReleaseInput,
  type RecordReleaseResult,
} from '../scene/releases'
import type { ProjectStructure } from '../scene/projectStructure'
import {
  buildHandoffContract,
  validateHandoffContract,
  type HandoffRefusal,
} from '../scene/workflowHandoff'
import { MAX_PACKET_BYTES, inspectProductionPacket } from './verifyProductionPacket'
import { downloadBlob } from './download'
import {
  buildReviewKit,
  reviewKitFilename,
  type ReviewKitRefusal,
} from '../scene/reviewKit'

export interface ReleaseHandoffConfig {
  project: ProjectStructure
  releases: readonly ReleaseEntry[]
  fileFormatVersion: number
  appVersion: string
  captureProjectFile?: () => string
  onAttachHandoff?: (input: {
    releaseId: string
    contractId: string
    exportedAt?: Date
    projectSnapshot?: { schemaVersion: 1; json: string; sha256: string }
  }) => Promise<{ ok: true } | { ok: false; reason: AttachContractRefusal }>
}

export interface ReleaseRecording {
  captureSource: () => string
  onRecord: (input: RecordReleaseInput) => Promise<RecordReleaseResult>
  handoff?: ReleaseHandoffConfig
}

const ATTACH_REFUSAL_TEXT: Record<AttachContractRefusal, string> = {
  'not-found': 'The recorded release is no longer in this file.',
  conflict: 'This release already has a different handoff contract.',
  stale: 'The release list changed. Try again.',
}

const HANDOFF_REFUSAL_TEXT: Record<HandoffRefusal, string> = {
  'unreadable-release': 'This release entry cannot be read.',
  'packet-hash-mismatch': 'The selected ZIP is not the packet this release recorded.',
  'invalid-manifest': 'The selected packet has no readable production manifest.',
  'source-mismatch': 'The packet manifest does not match the release source digest.',
  'invalid-source': 'The frozen release source is not readable.',
  'invalid-assessment': 'This release assessment is blocked or internally inconsistent.',
  'invalid-project-snapshot': 'The project snapshot is not readable.',
  'invalid-item': 'An item references an ID missing from the frozen snapshot.',
  'invalid-cutlist': 'A cutlist number must be exactly six digits.',
  'invalid-revision': 'The release revision chain is inconsistent.',
}

const KIT_REFUSAL_TEXT: Record<ReviewKitRefusal, string> = {
  ...HANDOFF_REFUSAL_TEXT,
  'integrity-not-passed':
    'The selected packet did not pass local integrity verification. Regenerate it before building a review kit.',
  'invalid-project-file':
    'The current project file does not contain this recorded release. Save the project after recording the release, then try again.',
}

type Recordable = 'match' | 'mismatch' | 'no-digest' | null

const REFUSAL_TEXT: Record<RecordRefusal, string> = {
  'not-ready':
    'A blocked packet cannot be recorded as a release. Correct the blockers and export again.',
  'review-not-acknowledged': 'Tick the box to confirm you reviewed the open review items.',
  'invalid-manifest-hash': 'This packet does not carry a valid source digest.',
  'invalid-packet-hash': 'The release assessment carries no valid packet digest.',
  'source-mismatch':
    'The model changed since this packet was exported. Re-export the packet, then verify it again.',
  'invalid-name': 'Enter who is releasing this (1 to 100 characters).',
  'duplicate-packet': 'This packet is already recorded as a release.',
  unchanged: 'Nothing has changed since the latest recorded release.',
  'source-too-large': 'The project is too large to record (limit 16 MiB).',
  'release-limit': 'This file already holds the maximum of 25 recorded releases.',
  stale: 'The release list changed. Try again.',
}

export function ProductionReleaseGate({
  packet,
  recording,
}: {
  packet: Uint8Array
  recording?: ReleaseRecording
}) {
  const alive = useRef(false)
  const [mode, setMode] = useState<'initial' | 'revision'>('revision')
  const [earlier, setEarlier] = useState<File | null>(null)
  const [review, setReview] = useState<File | null>(null)
  const [record, setRecord] = useState<ProductionReleaseRecord | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [recordable, setRecordable] = useState<Recordable>(null)
  const [packetSource, setPacketSource] = useState<string | null>(null)
  const [releasedBy, setReleasedBy] = useState('')
  const [acknowledged, setAcknowledged] = useState(false)
  const [recordMessage, setRecordMessage] = useState('')
  const [recorded, setRecorded] = useState(false)
  const [recordBusy, setRecordBusy] = useState(false)
  const [handoffRelease, setHandoffRelease] = useState<ProductionRelease | null>(null)
  const [handoffFile, setHandoffFile] = useState<File | null>(null)
  const [handoffBusy, setHandoffBusy] = useState(false)
  const [handoffMessage, setHandoffMessage] = useState('')
  const [kitBusy, setKitBusy] = useState(false)
  const [kitMessage, setKitMessage] = useState('')
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const reset = () => {
    setRecord(null)
    setError('')
    setRecordable(null)
    setPacketSource(null)
    setRecordMessage('')
    setRecorded(false)
    setAcknowledged(false)
    setHandoffRelease(null)
    setHandoffFile(null)
    setHandoffMessage('')
    setKitMessage('')
  }
  const assess = async () => {
    reset()
    setBusy(true)
    try {
      if (
        mode === 'revision' &&
        ((earlier?.size ?? 0) > MAX_PACKET_BYTES || (review?.size ?? 0) > 2 * 1024 * 1024)
      )
        throw new Error('Earlier packet or review exceeds its upload limit.')
      const result = await assessProductionRelease({
        packet,
        mode,
        earlierPacket:
          mode === 'revision' && earlier ? new Uint8Array(await earlier.arrayBuffer()) : undefined,
        reviewJson: mode === 'revision' && review ? await review.text() : undefined,
      })
      let state: Recordable = null
      let digest: string | null = null
      if (recording && result.status !== 'blocked') {
        digest = await packetSourceSha256(packet)
        state =
          digest === null
            ? 'no-digest'
            : digest === (await sha256Hex(recording.captureSource()))
              ? 'match'
              : 'mismatch'
      }
      if (alive.current) {
        setRecord(result)
        setPacketSource(digest)
        setRecordable(state)
      }
    } catch (error) {
      if (alive.current)
        setError(error instanceof Error ? error.message : 'Assessment could not finish.')
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  const downloadOutput = async (location: string) => {
    setError('')
    setBusy(true)
    try {
      const earlierLocation = location.startsWith('earlier:')
      if (earlierLocation && !earlier) throw new Error('Earlier packet is unavailable.')
      const source =
        earlierLocation && earlier ? new Uint8Array(await earlier.arrayBuffer()) : packet
      const path = location.replace(/^(earlier|current):/, '').split('#')[0]
      const inspected = await inspectProductionPacket(source)
      const bytes = inspected.files?.[path]
      if (!bytes) throw new Error('This output is unavailable from a verified packet.')
      if (alive.current)
        downloadBlob(
          new Uint8Array(bytes),
          `${earlierLocation ? 'earlier' : 'current'}-${path.split('/').at(-1)}`,
          path.endsWith('.pdf') ? 'application/pdf' : 'application/json',
        )
    } catch (error) {
      if (alive.current)
        setError(error instanceof Error ? error.message : 'Output could not be read.')
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  const recordThisRelease = async () => {
    if (!recording || !record || packetSource === null) return
    setRecordBusy(true)
    setRecordMessage('')
    try {
      const outcome = await recording.onRecord({
        assessment: record,
        packetSourceSha256: packetSource,
        liveSource: recording.captureSource(),
        releasedBy,
        acknowledgeReview: acknowledged,
      })
      if (!alive.current) return
      if (outcome.ok) {
        setRecorded(true)
        setHandoffRelease(outcome.release)
        setRecordMessage(`Recorded as revision ${outcome.release.revision}.`)
      } else setRecordMessage(REFUSAL_TEXT[outcome.reason])
    } catch (error) {
      if (alive.current)
        setRecordMessage(
          error instanceof Error ? error.message : 'The release could not be recorded.',
        )
    } finally {
      if (alive.current) setRecordBusy(false)
    }
  }
  const exportHandoff = async () => {
    const config = recording?.handoff
    if (!config || !handoffRelease) return
    if (!recorded && !handoffFile) {
      setHandoffMessage('Choose the original handoff JSON to reuse its frozen project snapshot.')
      return
    }
    setHandoffBusy(true)
    setHandoffMessage('')
    try {
      let project = config.project
      if (handoffFile) {
        const previous = await validateHandoffContract(JSON.parse(await handoffFile.text()))
        project = JSON.parse(previous.projectSnapshot.json) as ProjectStructure
      }
      const result = await buildHandoffContract({
        release: handoffRelease,
        packet,
        project,
        fileFormatVersion: config.fileFormatVersion,
        appVersion: config.appVersion,
      })
      if (!result.ok) {
        setHandoffMessage(HANDOFF_REFUSAL_TEXT[result.reason])
        return
      }
      if (config.onAttachHandoff) {
        const attached = await config.onAttachHandoff({
          releaseId: handoffRelease.id,
          contractId: result.contract.contractId,
          exportedAt: new Date(),
          projectSnapshot: result.contract.projectSnapshot,
        })
        if (!attached.ok) {
          setHandoffMessage(ATTACH_REFUSAL_TEXT[attached.reason])
          return
        }
      }
      let name = 'project'
      try {
        const source = JSON.parse(handoffRelease.source) as { projectName?: unknown }
        if (typeof source.projectName === 'string' && source.projectName.trim())
          name = source.projectName
      } catch {
        // The builder already validated the frozen source; keep a safe filename if this parse fails.
      }
      const safeName = name.replace(/[\\/:*?"<>|]/g, '-') || 'project'
      downloadBlob(
        JSON.stringify(result.contract, null, 2) + '\n',
        `${safeName}-handoff-r${handoffRelease.revision}.json`,
        'application/json',
      )
      setHandoffMessage(
        'Handoff contract exported. It remains a candidate until workflow acknowledgement.',
      )
    } catch (error) {
      setHandoffMessage(
        error instanceof Error ? error.message : 'Handoff contract could not be built.',
      )
    } finally {
      if (alive.current) setHandoffBusy(false)
    }
  }
  const exportReviewKit = async () => {
    const config = recording?.handoff
    if (!recording || !config?.captureProjectFile || !handoffRelease) return
    if (!recorded && !handoffFile) {
      setKitMessage('Choose the original handoff JSON to reuse its frozen project snapshot.')
      return
    }
    setKitBusy(true)
    setKitMessage('')
    try {
      let project = config.project
      if (handoffFile) {
        const previous = await validateHandoffContract(JSON.parse(await handoffFile.text()))
        project = JSON.parse(previous.projectSnapshot.json) as ProjectStructure
      }
      const result = await buildReviewKit({
        release: handoffRelease,
        packet,
        project,
        projectFile: config.captureProjectFile(),
        fileFormatVersion: config.fileFormatVersion,
        appVersion: config.appVersion,
        liveSource: recording.captureSource(),
      })
      if (!result.ok) {
        setKitMessage(KIT_REFUSAL_TEXT[result.reason])
        return
      }
      downloadBlob(
        result.bytes as BlobPart,
        reviewKitFilename(result.manifest.project.name, handoffRelease.revision),
        'application/zip',
      )
      setKitMessage(
        result.manifest.workingSourceMatchesRelease === false
          ? 'Review kit exported. The working project has changed since this release was recorded — kit check 7.8 will fail.'
          : 'Review kit exported. All packet digests agree.',
      )
    } catch (error) {
      setKitMessage(error instanceof Error ? error.message : 'Review kit could not be built.')
    } finally {
      if (alive.current) setKitBusy(false)
    }
  }
  const handoffReleases = (recording?.handoff?.releases ?? []).filter(isReadable)
  const openReviewItems =
    record?.findings.filter((f) => f.category === 'review-required').length ?? 0
  const needsAcknowledgment = record?.status === 'review-required'
  return (
    <section aria-label="Production release gate" className="my-4 rounded border p-3">
      <h3 className="font-semibold">Production release gate</h3>
      <p>
        Assess this exact packet for technical release readiness. Formal production approval is
        recorded separately. Packet exports remain available for correcting blockers.
      </p>
      <label className="block">
        Release context{' '}
        <select
          value={mode}
          disabled={busy || recordBusy}
          onChange={(event) => {
            reset()
            setMode(event.target.value as 'initial' | 'revision')
          }}
        >
          <option value="revision">Revision of an earlier packet</option>
          <option value="initial">Initial release — no predecessor</option>
        </select>
      </label>
      {mode === 'revision' && (
        <>
          <label className="block">
            Earlier release packet ZIP{' '}
            <input
              type="file"
              accept=".zip"
              disabled={busy || recordBusy}
              onChange={(event) => {
                reset()
                setEarlier(event.target.files?.[0] ?? null)
              }}
            />
          </label>
          <label className="block">
            Saved revision review JSON{' '}
            <input
              type="file"
              accept=".json"
              disabled={busy || recordBusy}
              onChange={(event) => {
                reset()
                setReview(event.target.files?.[0] ?? null)
              }}
            />
          </label>
          <p>
            The review must match a fresh comparison of the earlier and current ZIPs. All changes,
            outputs and limitations require acknowledgment.
          </p>
        </>
      )}
      <Button disabled={busy || recordBusy} onClick={() => void assess()}>
        Assess production release
      </Button>
      <div aria-live="polite">
        {busy && <p>Assessing release…</p>}
        {error && <p role="alert">{error}</p>}
        {record && (
          <>
            <h4>
              {record.status === 'blocked'
                ? 'Release blocked'
                : record.status === 'review-required'
                  ? 'Release review required'
                  : 'Technically ready for release'}
            </h4>
            <p>Formal production approval: not recorded.</p>
            <p className="break-all">Packet SHA-256: {record.packetSha256}</p>
            <p>
              {record.findings.filter((f) => f.category === 'blocker').length} blockers ·{' '}
              {record.findings.filter((f) => f.category === 'review-required').length} require
              review
            </p>
            <Button
              variant="outline"
              onClick={() =>
                downloadBlob(
                  JSON.stringify(record, null, 2) + '\n',
                  `production-release-${record.packetSha256.slice(0, 12)}.json`,
                  'application/json',
                )
              }
            >
              Download release record
            </Button>
            {recordable === 'mismatch' && <p role="alert">{REFUSAL_TEXT['source-mismatch']}</p>}
            {recordable === 'no-digest' && (
              <p role="alert">{REFUSAL_TEXT['invalid-manifest-hash']}</p>
            )}
            {recordable === 'match' && !recorded && (
              <div className="my-3">
                <label className="block">
                  Released by{' '}
                  <input
                    value={releasedBy}
                    maxLength={100}
                    disabled={recordBusy}
                    onChange={(event) => setReleasedBy(event.target.value)}
                  />
                </label>
                {needsAcknowledgment && (
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={acknowledged}
                      disabled={recordBusy}
                      onChange={(event) => setAcknowledged(event.target.checked)}
                    />{' '}
                    I have reviewed the {openReviewItems} open review{' '}
                    {openReviewItems === 1 ? 'item' : 'items'} in this assessment
                  </label>
                )}
                <p className="text-sm">
                  Recording stores a frozen copy of this project and this assessment, including the
                  open review items
                  {record.findings.length > 200 && ' (the release record lists all of them)'}, in
                  the file. The name is typed, not verified, and this is not formal approval.
                </p>
                <Button
                  disabled={
                    recordBusy || releasedBy.trim() === '' || (needsAcknowledgment && !acknowledged)
                  }
                  onClick={() => void recordThisRelease()}
                >
                  Record release
                </Button>
              </div>
            )}
            {recordMessage && <p role={recorded ? 'status' : 'alert'}>{recordMessage}</p>}
            <ul>
              {record.findings.slice(0, 200).map((finding) => (
                <li key={`${finding.source}:${finding.reference}`} className="my-2 border-t">
                  <p>
                    {finding.category}: {finding.message}
                  </p>
                  <p className="break-all">{finding.reference}</p>
                  <p>
                    {finding.partIds.map((id) => `Part ${id}`).join(', ')}
                    {finding.operationId && ` · Operation ${finding.operationId}`}
                  </p>
                  <p className="break-all">{finding.locations.join(' ↔ ')}</p>
                  {[...new Set(finding.locations)]
                    .filter(
                      (location) =>
                        /\.(pdf|json)(#|$)/.test(location) && location !== 'revision-review.json',
                    )
                    .map((location) => (
                      <Button
                        key={location}
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => void downloadOutput(location)}
                      >
                        Download output {location}
                      </Button>
                    ))}
                </li>
              ))}
            </ul>
            {record.findings.length > 200 && (
              <p>Showing 200 findings. The release record includes every finding.</p>
            )}
            <details>
              <summary>Release assessment scope</summary>
              {record.limitations.map((limit) => (
                <p key={limit}>{limit}</p>
              ))}
            </details>
          </>
        )}
      </div>
      {recording?.handoff && (
        <div className="my-3 border-t pt-3">
          <h4>Workflow handoff contract</h4>
          <p>
            Export an inspectable JSON contract for a recorded release. It carries frozen project
            identity and remains a candidate until the workflow acknowledges a matching receipt.
          </p>
          <label className="block">
            Recorded release{' '}
            <select
              value={handoffRelease?.id ?? ''}
              disabled={handoffBusy}
              onChange={(event) => {
                const id = event.target.value
                setHandoffRelease(handoffReleases.find((release) => release.id === id) ?? null)
                setHandoffMessage('')
                setKitMessage('')
              }}
            >
              <option value="">Choose a recorded release</option>
              {handoffReleases.map((release) => (
                <option key={release.id} value={release.id}>
                  Revision {release.revision} · {release.packetSha256.slice(0, 12)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Original handoff JSON (required after reload){' '}
            <input
              type="file"
              accept=".json"
              disabled={handoffBusy}
              onChange={(event) => {
                setHandoffFile(event.target.files?.[0] ?? null)
                setHandoffMessage('')
                setKitMessage('')
              }}
            />
          </label>
          <Button
            disabled={handoffBusy || handoffRelease === null || (!recorded && !handoffFile)}
            onClick={() => void exportHandoff()}
          >
            Export handoff contract
          </Button>
          {handoffMessage && (
            <p role={handoffMessage.startsWith('Handoff contract exported') ? 'status' : 'alert'}>
              {handoffMessage}
            </p>
          )}
          {recording?.handoff.captureProjectFile && (
            <div className="my-3 border-t pt-3">
              <h5 className="font-semibold">Shop-floor review kit</h5>
              <p>
                Export one ZIP for the shop-floor review: the project file, packet, release record,
                handoff contract, verification report and a manifest with every SHA-256 value.
              </p>
              <Button
                disabled={kitBusy || handoffRelease === null || (!recorded && !handoffFile)}
                onClick={() => void exportReviewKit()}
              >
                Export review kit
              </Button>
              {kitMessage && (
                <p role={kitMessage.startsWith('Review kit exported') ? 'status' : 'alert'}>
                  {kitMessage}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
