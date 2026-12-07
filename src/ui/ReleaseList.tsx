import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  isReadable,
  type ProductionRelease,
  type ReceiptRefusal,
  type ReleaseEntry,
  type ReleaseIntegrity,
  type WorkflowStatus,
} from '../scene/releases'

const INTEGRITY_TEXT: Record<ReleaseIntegrity, string> = {
  ok: 'Integrity check passed',
  corrupted: 'Integrity check failed: the stored snapshot differs from its recorded hash',
  unreadable: 'Unreadable entry, preserved in the file as read',
}

const WORKFLOW_TEXT: Record<WorkflowStatus, string> = {
  candidate: 'Candidate — no workflow receipt',
  registered: 'Registered by workflow — awaiting acknowledgement',
  current: 'Current per workflow receipt',
  superseded: 'Superseded by a newer acknowledged receipt',
  rejected: 'Registration rejected — retry available',
}

const RECEIPT_REFUSAL_TEXT: Record<ReceiptRefusal, string> = {
  'not-found': 'The release is no longer in this file.',
  'invalid-receipt': 'The selected file is not a valid workflow receipt.',
  'no-contract': 'Export a handoff contract for this release before importing a receipt.',
  mismatch: 'This receipt refers to a different contract or packet.',
  'corrupted-snapshot': 'The frozen snapshot failed its integrity check.',
  'release-limit': 'This release already holds the maximum number of receipts.',
  stale: 'The release list changed. Try again.',
}

export function ReleaseList({
  releases,
  integrity,
  workflowStatuses,
  projectId,
  onApplyReceipt,
  onCompare,
}: {
  releases: readonly ReleaseEntry[]
  integrity: readonly ReleaseIntegrity[] | null
  workflowStatuses?: readonly WorkflowStatus[]
  projectId?: string
  onApplyReceipt?: (input: {
    releaseId: string
    receipt: unknown
  }) => Promise<{ ok: true } | { ok: false; reason: ReceiptRefusal }>
  onCompare?: (release: ProductionRelease) => void
}) {
  const [receiptMessages, setReceiptMessages] = useState<Record<string, string>>({})
  if (releases.length === 0) return null
  void projectId
  const newest = Math.max(0, ...releases.filter(isReadable).map((release) => release.revision))
  const rows = releases
    .map((entry, index) => ({
      entry,
      status: integrity?.[index],
      workflow: workflowStatuses?.[index] ?? 'candidate',
    }))
    .reverse()
  const importReceipt = async (release: ProductionRelease, file: File | undefined) => {
    if (!onApplyReceipt || !file) return
    setReceiptMessages((prev) => ({ ...prev, [release.id]: '' }))
    try {
      const receipt = JSON.parse(await file.text()) as unknown
      const result = await onApplyReceipt({ releaseId: release.id, receipt })
      setReceiptMessages((prev) => ({
        ...prev,
        [release.id]: result.ok ? 'Receipt imported.' : RECEIPT_REFUSAL_TEXT[result.reason],
      }))
    } catch {
      setReceiptMessages((prev) => ({
        ...prev,
        [release.id]: RECEIPT_REFUSAL_TEXT['invalid-receipt'],
      }))
    }
  }
  return (
    <section aria-label="Recorded releases" className="my-4 rounded border p-3">
      <h3 className="font-semibold">Recorded releases</h3>
      <p className="text-sm">
        Recorded in this project file. A record is not formal approval, and the releasing name is
        typed by the user and unverified. The integrity check detects accidental corruption only.
      </p>
      <ul className="mt-2 space-y-2 text-sm">
        {rows.map(({ entry, status, workflow }, position) => (
          <li
            key={isReadable(entry) ? entry.id : `unreadable-${position}`}
            className="border-t pt-2"
          >
            {isReadable(entry) ? (
              <>
                <p className="font-medium">
                  Revision {entry.revision} ·{' '}
                  {entry.revision === newest ? 'Latest recorded' : 'Older recorded'}
                </p>
                <p>Workflow: {WORKFLOW_TEXT[workflow]}</p>
                <p>
                  {entry.releasedBy} (self-declared, unverified) · {entry.releasedAt}
                </p>
                {(entry.acknowledgedReviewItems ?? 0) > 0 && (
                  <p>
                    Recorded with {entry.acknowledgedReviewItems} open review items acknowledged
                  </p>
                )}
                <p className="break-all">Packet {entry.packetSha256.slice(0, 12)}</p>
                {status === 'ok' && onCompare && (
                  <Button
                    variant="outline"
                    aria-label={`Compare current design with revision ${entry.revision}`}
                    onClick={() => onCompare(entry)}
                  >
                    Compare with this release
                  </Button>
                )}
                {onApplyReceipt && (
                  <label className="block">
                    Import workflow receipt for revision {entry.revision}{' '}
                    <input
                      type="file"
                      accept=".json"
                      aria-label={`Import workflow receipt for revision ${entry.revision}`}
                      onChange={(event) => void importReceipt(entry, event.target.files?.[0])}
                    />
                  </label>
                )}
                {receiptMessages[entry.id] && <p role="status">{receiptMessages[entry.id]}</p>}
                <p>Snapshot {Math.max(1, Math.round(entry.source.length / 1024))} KiB</p>
              </>
            ) : null}
            <p>
              {isReadable(entry)
                ? status === undefined
                  ? 'Checking integrity…'
                  : INTEGRITY_TEXT[status]
                : INTEGRITY_TEXT.unreadable}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
