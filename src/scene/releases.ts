import type { ProductionReleaseRecord } from '../ui/productionReleaseAssessment'
import {
  validateHandoffReceipt,
  validateHandoffWithdrawal,
  type WorkflowHandoffReceipt,
  type WorkflowHandoffWithdrawal,
} from './workflowReceipt'

export type { WorkflowHandoffReceipt, WorkflowHandoffWithdrawal } from './workflowReceipt'

export const MAX_RELEASE_SOURCE_BYTES = 16 * 1024 * 1024
export const MAX_RELEASED_BY_LENGTH = 100
export const MAX_RELEASES = 25 // each entry holds a whole scene; the file must not grow without bound

const HEX64 = /^[a-f0-9]{64}$/

export interface WorkflowReleaseHandoff {
  contractId: string // `${project.id}:${packetSha256}` at export time
  exportedAt: string
  receipts: WorkflowHandoffReceipt[]
  importedAt?: string
  withdrawal?: WorkflowHandoffWithdrawal
  projectSnapshot?: { schemaVersion: 1; json: string; sha256: string }
}

export interface ProductionRelease {
  id: string
  revision: number // file-local; identify a release across files by packetSha256
  releasedBy: string
  identity: 'self-declared'
  releasedAt: string
  packetSha256: string
  sourceSha256: string
  assessment: ProductionReleaseRecord
  // How many review-required findings the releaser ticked as reviewed. Absent on entries written
  // before review-required packets could be recorded, which were all technically ready (0).
  acknowledgedReviewItems?: number
  // The exact text the packet manifest's sourceSha256 covers. A string, never an object: saving
  // rounds floats to 6 dp, which would change the hash.
  source: string
  // Optional so older files load unchanged. Unknown fields inside a release survive older builds
  // through readRelease's object spread, which is why receipts live here and not at file top level.
  handoff?: WorkflowReleaseHandoff
}

export interface UnreadableRelease {
  unreadable: true
  raw: unknown
}

export type ReleaseEntry = ProductionRelease | UnreadableRelease
export type ReleaseIntegrity = 'ok' | 'corrupted' | 'unreadable'

export const isReadable = (entry: ReleaseEntry): entry is ProductionRelease =>
  (entry as UnreadableRelease).unreadable !== true

export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function sha256Hex(text: string): Promise<string> {
  return sha256Bytes(new TextEncoder().encode(text))
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isNullOrHex = (value: unknown): boolean =>
  value === null || (typeof value === 'string' && HEX64.test(value))

const openReviewItems = (assessment: ProductionReleaseRecord): number =>
  assessment.findings.filter((finding) => finding.category === 'review-required').length

function readHandoff(
  value: unknown,
  packetSha256: string,
): WorkflowReleaseHandoff | undefined | null {
  if (value === undefined) return undefined
  if (!isRecord(value)) return null
  const { contractId, exportedAt, receipts, importedAt, withdrawal } = value
  if (typeof contractId !== 'string' || !contractId.endsWith(`:${packetSha256}`)) return null
  if (typeof exportedAt !== 'string' || !Number.isFinite(Date.parse(exportedAt))) return null
  if (!Array.isArray(receipts)) return null
  let parsed: WorkflowHandoffReceipt[]
  try {
    parsed = receipts.map((receipt) => validateHandoffReceipt(receipt))
  } catch {
    return null
  }
  if (parsed.some((receipt) => receipt.packetSha256 !== packetSha256)) return null
  if (
    importedAt !== undefined &&
    (typeof importedAt !== 'string' || !Number.isFinite(Date.parse(importedAt)))
  )
    return null
  const handoff: WorkflowReleaseHandoff = { contractId, exportedAt, receipts: parsed }
  if (importedAt !== undefined) handoff.importedAt = importedAt as string
  if (withdrawal !== undefined) {
    let parsedWithdrawal: WorkflowHandoffWithdrawal
    try {
      parsedWithdrawal = validateHandoffWithdrawal(withdrawal)
    } catch {
      return null
    }
    if (
      parsedWithdrawal.contractId !== contractId ||
      parsedWithdrawal.packetSha256 !== packetSha256
    )
      return null
    handoff.withdrawal = parsedWithdrawal
  }
  const { projectSnapshot } = value
  if (projectSnapshot !== undefined) {
    if (!isRecord(projectSnapshot)) return null
    const { schemaVersion, json, sha256 } = projectSnapshot
    if (
      schemaVersion !== 1 ||
      typeof json !== 'string' ||
      typeof sha256 !== 'string' ||
      !HEX64.test(sha256)
    )
      return null
    handoff.projectSnapshot = { schemaVersion: 1, json, sha256: sha256.toLowerCase() }
  }
  return handoff
}

function readRelease(value: unknown): ProductionRelease | null {
  if (!isRecord(value)) return null
  // A stray key would make isReadable misread a valid entry, and releasesForFile would drop it.
  if ('unreadable' in value) return null
  const { id, revision, releasedBy, identity, releasedAt, packetSha256, sourceSha256, source } =
    value
  if (typeof id !== 'string' || id === '') return null
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) return null
  if (
    typeof releasedBy !== 'string' ||
    releasedBy.trim() === '' ||
    releasedBy.length > MAX_RELEASED_BY_LENGTH
  )
    return null
  if (identity !== 'self-declared') return null
  if (typeof releasedAt !== 'string' || !Number.isFinite(Date.parse(releasedAt))) return null
  if (typeof packetSha256 !== 'string' || !HEX64.test(packetSha256)) return null
  if (typeof sourceSha256 !== 'string' || !HEX64.test(sourceSha256)) return null
  if (typeof source !== 'string') return null
  const assessment = value.assessment
  if (
    !isRecord(assessment) ||
    assessment.schemaVersion !== 1 ||
    assessment.kind !== 'production-release-assessment' ||
    (assessment.status !== 'technically-ready' && assessment.status !== 'review-required') ||
    assessment.packetSha256 !== packetSha256 ||
    assessment.formalApproval !== 'not-recorded' ||
    !Array.isArray(assessment.findings) ||
    !assessment.findings.every(
      (finding) =>
        isRecord(finding) &&
        (finding.category === 'blocker' || finding.category === 'review-required'),
    ) ||
    !Array.isArray(assessment.limitations) ||
    !assessment.limitations.every((item) => typeof item === 'string') ||
    typeof assessment.assessedAt !== 'string' ||
    !Number.isFinite(Date.parse(assessment.assessedAt)) ||
    !isRecord(assessment.revision) ||
    (assessment.revision.mode !== 'initial' && assessment.revision.mode !== 'revision') ||
    !isNullOrHex(assessment.revision.beforeSha256) ||
    !isNullOrHex(assessment.revision.reviewSha256)
  )
    return null
  // A record that contradicts itself is unreadable: a blocker never records, a ready packet has
  // nothing to acknowledge, and a review-required one lists review items and acknowledged exactly
  // what it listed.
  const record = assessment as unknown as ProductionReleaseRecord
  const acknowledged = value.acknowledgedReviewItems
  if (record.findings.some((finding) => finding.category === 'blocker')) return null
  if (
    record.status === 'technically-ready'
      ? record.findings.length !== 0 || (acknowledged !== undefined && acknowledged !== 0)
      : openReviewItems(record) === 0 || acknowledged !== openReviewItems(record)
  )
    return null
  // Chars never exceed bytes, so this never rejects a source the recorder accepted. JSON validity
  // is not checked: a matching sourceSha256 (verifyReleases) is what ties it to what was captured.
  if (source.length > MAX_RELEASE_SOURCE_BYTES) return null
  const handoff = readHandoff(value.handoff, packetSha256 as string)
  if (handoff === null) return null
  // Spread first so a field a newer build added survives a save-as-copy; the validated fields win.
  return {
    ...(value as object),
    id,
    revision,
    releasedBy,
    identity,
    releasedAt,
    packetSha256,
    sourceSha256,
    assessment: record,
    source,
    ...(handoff === undefined ? {} : { handoff }),
  }
}

// Structure only: hashing is async, so parseFile stays synchronous and verifyReleases runs after load.
// A damaged or duplicate entry is kept as unreadable rather than failing the whole file.
export function parseReleases(value: unknown): ReleaseEntry[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) return [{ unreadable: true, raw: value }]
  const ids = new Set<string>()
  const revisions = new Set<number>()
  return value.map((raw): ReleaseEntry => {
    const release = readRelease(raw)
    if (!release || ids.has(release.id) || revisions.has(release.revision))
      return { unreadable: true, raw }
    ids.add(release.id)
    revisions.add(release.revision)
    return release
  })
}

export function releasesForFile(entries: readonly ReleaseEntry[]): unknown[] {
  return entries.map((entry) => (isReadable(entry) ? entry : entry.raw))
}

// Detects accidental corruption only: the digest is stored beside the data it covers in an
// editable file, so it is not evidence against deliberate edits.
export function verifyReleases(entries: readonly ReleaseEntry[]): Promise<ReleaseIntegrity[]> {
  return Promise.all(
    entries.map(async (entry): Promise<ReleaseIntegrity> => {
      if (!isReadable(entry)) return 'unreadable'
      return (await sha256Hex(entry.source)) === entry.sourceSha256 ? 'ok' : 'corrupted'
    }),
  )
}

export type RecordRefusal =
  | 'not-ready'
  | 'review-not-acknowledged'
  | 'invalid-manifest-hash'
  | 'invalid-packet-hash'
  | 'source-mismatch'
  | 'invalid-name'
  | 'duplicate-packet'
  | 'unchanged'
  | 'source-too-large'
  | 'release-limit'
  | 'stale' // returned by useFile when the list changed while a record was in flight

export interface RecordReleaseInput {
  assessment: ProductionReleaseRecord
  packetSourceSha256: string // sourceSha256 from the verified packet manifest
  liveSource: string // captureProductionSource(...) of the live project
  releasedBy: string
  acknowledgeReview?: boolean // the releaser ticked that the open review items were reviewed
  releasedAt?: Date
  id?: string
}

export type RecordReleaseResult =
  | { ok: true; releases: ReleaseEntry[]; release: ProductionRelease }
  | { ok: false; reason: RecordRefusal }

const refuse = (reason: RecordRefusal): RecordReleaseResult => ({ ok: false, reason })

export async function recordRelease(
  existing: readonly ReleaseEntry[],
  input: RecordReleaseInput,
): Promise<RecordReleaseResult> {
  const { assessment } = input
  // Refuse whatever readRelease would reject, so a recorded release always reloads.
  if (
    assessment.status === 'blocked' ||
    assessment.findings.some((finding) => finding.category !== 'review-required') ||
    (assessment.status === 'technically-ready'
      ? assessment.findings.length !== 0
      : openReviewItems(assessment) === 0)
  )
    return refuse('not-ready')
  if (assessment.status === 'review-required' && input.acknowledgeReview !== true)
    return refuse('review-not-acknowledged')
  const packetSource = input.packetSourceSha256.toLowerCase()
  if (!HEX64.test(packetSource)) return refuse('invalid-manifest-hash')
  if (!HEX64.test(assessment.packetSha256)) return refuse('invalid-packet-hash')
  const releasedBy = input.releasedBy.trim()
  if (releasedBy === '' || releasedBy.length > MAX_RELEASED_BY_LENGTH) return refuse('invalid-name')
  if (new TextEncoder().encode(input.liveSource).length > MAX_RELEASE_SOURCE_BYTES)
    return refuse('source-too-large')
  const sourceSha256 = await sha256Hex(input.liveSource)
  if (sourceSha256 !== packetSource) return refuse('source-mismatch')
  const readable = existing.filter(isReadable)
  if (existing.length >= MAX_RELEASES) return refuse('release-limit')
  if (readable.some((release) => release.packetSha256 === assessment.packetSha256))
    return refuse('duplicate-packet')
  const newest = readable.reduce<ProductionRelease | undefined>(
    (best, release) => (best === undefined || release.revision > best.revision ? release : best),
    undefined,
  )
  if (newest?.sourceSha256 === sourceSha256) return refuse('unchanged')
  const release: ProductionRelease = {
    id: input.id ?? crypto.randomUUID(),
    revision: (newest?.revision ?? 0) + 1,
    releasedBy,
    identity: 'self-declared',
    releasedAt: new Date(input.releasedAt ?? new Date()).toISOString(),
    packetSha256: assessment.packetSha256,
    sourceSha256,
    assessment,
    source: input.liveSource,
    acknowledgedReviewItems:
      assessment.status === 'review-required' ? openReviewItems(assessment) : 0,
  }
  return { ok: true, releases: [...existing, release], release }
}

export type WorkflowStatus =
  | 'candidate'
  | 'registered'
  | 'current'
  | 'superseded'
  | 'rejected'
  | 'withdrawn'

const receiptTime = (receipt: WorkflowHandoffReceipt): string =>
  receipt.status === 'acknowledged'
    ? (receipt.acknowledgedAt ?? receipt.registeredAt)
    : receipt.registeredAt

const receiptMatches = (release: ProductionRelease, receipt: WorkflowHandoffReceipt): boolean =>
  release.handoff?.contractId === receipt.contractId &&
  release.packetSha256 === receipt.packetSha256

const latestAcknowledgement = (release: ProductionRelease): string | null =>
  release.handoff?.receipts
    .filter((receipt) => receipt.status === 'acknowledged' && receiptMatches(release, receipt))
    .map(receiptTime)
    .sort()
    .at(-1) ?? null

const isWithdrawn = (release: ProductionRelease): boolean => {
  const withdrawal = release.handoff?.withdrawal
  if (withdrawal === undefined) return false
  if (
    withdrawal.contractId !== release.handoff?.contractId ||
    withdrawal.packetSha256 !== release.packetSha256
  )
    return false
  const acknowledged = latestAcknowledgement(release)
  return acknowledged === null || withdrawal.withdrawnAt > acknowledged
}

// The result is aligned with `releases`; an unreadable or corrupted entry is never current.
export function deriveWorkflowStatuses(
  releases: readonly ReleaseEntry[],
  integrity: readonly ReleaseIntegrity[] | null,
): WorkflowStatus[] {
  const entries = releases.map((entry, index) => ({
    entry,
    integrity: integrity?.[index],
    index,
  }))
  const acknowledged = entries.filter(
    ({ entry, integrity: state }) =>
      integrity !== null &&
      state === 'ok' &&
      isReadable(entry) &&
      entry.handoff !== undefined &&
      !isWithdrawn(entry) &&
      latestAcknowledgement(entry) !== null,
  )
  const current = acknowledged.reduce<(typeof acknowledged)[number] | undefined>((best, item) => {
    if (best === undefined) return item
    const entry = item.entry as ProductionRelease
    const incumbent = best.entry as ProductionRelease
    const itemTime = latestAcknowledgement(entry)!
    const bestTime = latestAcknowledgement(incumbent)!
    if (itemTime !== bestTime) return itemTime > bestTime ? item : best
    return entry.revision > incumbent.revision ? item : best
  }, undefined)

  return releases.map((entry, index) => {
    if (
      integrity === null ||
      integrity[index] !== 'ok' ||
      !isReadable(entry) ||
      entry.handoff === undefined
    )
      return 'candidate'
    const receipts = entry.handoff.receipts.filter((receipt) => receiptMatches(entry, receipt))
    if (isWithdrawn(entry)) return 'withdrawn'
    if (receipts.some((receipt) => receipt.status === 'acknowledged'))
      return current?.entry === entry ? 'current' : 'superseded'
    const latest = [...receipts].sort((a, b) => receiptTime(b).localeCompare(receiptTime(a)))[0]
    if (latest?.status === 'registered') return 'registered'
    if (latest?.status === 'rejected') return 'rejected'
    return 'candidate'
  })
}

export type AttachContractRefusal = 'not-found' | 'conflict' | 'stale'
export type AttachContractResult =
  | { ok: true; releases: ReleaseEntry[] }
  | { ok: false; reason: AttachContractRefusal }

export function attachWorkflowContract(
  entries: readonly ReleaseEntry[],
  input: {
    releaseId: string
    contractId: string
    exportedAt?: Date
    projectSnapshot?: WorkflowReleaseHandoff['projectSnapshot']
  },
): AttachContractResult {
  const target = entries.find((entry) => isReadable(entry) && entry.id === input.releaseId)
  if (target === undefined || !isReadable(target)) return { ok: false, reason: 'not-found' }
  if (target.handoff !== undefined && target.handoff.contractId !== input.contractId)
    return { ok: false, reason: 'conflict' }
  const handoff: WorkflowReleaseHandoff = {
    contractId: input.contractId,
    exportedAt: new Date(input.exportedAt ?? new Date()).toISOString(),
    receipts: target.handoff?.receipts ?? [],
    ...(target.handoff?.importedAt === undefined ? {} : { importedAt: target.handoff.importedAt }),
    ...(target.handoff?.withdrawal === undefined ? {} : { withdrawal: target.handoff.withdrawal }),
    ...(input.projectSnapshot === undefined && target.handoff?.projectSnapshot === undefined
      ? {}
      : { projectSnapshot: input.projectSnapshot ?? target.handoff?.projectSnapshot }),
  }
  return {
    ok: true,
    releases: entries.map((entry) => (entry === target ? { ...target, handoff } : entry)),
  }
}

export type ReceiptRefusal =
  | 'not-found'
  | 'invalid-receipt'
  | 'no-contract'
  | 'mismatch'
  | 'corrupted-snapshot'
  | 'release-limit'
  | 'stale'
export type ApplyReceiptResult =
  | { ok: true; releases: ReleaseEntry[] }
  | { ok: false; reason: ReceiptRefusal }

export function applyWorkflowReceipt(
  entries: readonly ReleaseEntry[],
  input: {
    releaseId: string
    projectId: string
    receipt: unknown
    integrity?: ReleaseIntegrity
    importedAt?: Date
  },
): ApplyReceiptResult {
  const target = entries.find((entry) => isReadable(entry) && entry.id === input.releaseId)
  if (target === undefined || !isReadable(target)) return { ok: false, reason: 'not-found' }
  if (input.integrity !== undefined && input.integrity !== 'ok')
    return { ok: false, reason: 'corrupted-snapshot' }
  let receipt: WorkflowHandoffReceipt
  try {
    receipt = validateHandoffReceipt(input.receipt)
  } catch {
    return { ok: false, reason: 'invalid-receipt' }
  }
  if (target.handoff === undefined) return { ok: false, reason: 'no-contract' }
  const expectedContract = `${input.projectId}:${target.packetSha256}`
  if (
    target.handoff.contractId !== expectedContract ||
    receipt.contractId !== target.handoff.contractId ||
    receipt.packetSha256 !== target.packetSha256
  )
    return { ok: false, reason: 'mismatch' }

  const duplicates = target.handoff.receipts.some(
    (stored) =>
      stored.contractId === receipt.contractId &&
      stored.packetSha256 === receipt.packetSha256 &&
      stored.status === receipt.status &&
      stored.registeredAt === receipt.registeredAt,
  )
  if (duplicates) return { ok: true, releases: [...entries] }
  if (receipt.status === 'acknowledged') {
    const latest = target.handoff.receipts
      .filter((stored) => stored.status === 'acknowledged')
      .map(receiptTime)
      .sort()
      .at(-1)
    if (latest !== undefined && latest > receiptTime(receipt))
      return { ok: true, releases: [...entries] }
  }
  const receipts = [...target.handoff.receipts, receipt]
    .sort((a, b) => receiptTime(a).localeCompare(receiptTime(b)))
    .slice(-100)
  const handoff: WorkflowReleaseHandoff = {
    ...target.handoff,
    receipts,
    importedAt: new Date(input.importedAt ?? new Date()).toISOString(),
  }
  return {
    ok: true,
    releases: entries.map((entry) => (entry === target ? { ...target, handoff } : entry)),
  }
}

export type WithdrawalRefusal =
  | 'not-found'
  | 'invalid-withdrawal'
  | 'no-contract'
  | 'mismatch'
  | 'corrupted-snapshot'
  | 'stale'
export type ApplyWithdrawalResult =
  | { ok: true; releases: ReleaseEntry[] }
  | { ok: false; reason: WithdrawalRefusal }

export function applyWorkflowWithdrawal(
  entries: readonly ReleaseEntry[],
  input: {
    releaseId: string
    projectId: string
    withdrawal: unknown
    integrity?: ReleaseIntegrity
    importedAt?: Date
  },
): ApplyWithdrawalResult {
  const target = entries.find((entry) => isReadable(entry) && entry.id === input.releaseId)
  if (target === undefined || !isReadable(target)) return { ok: false, reason: 'not-found' }
  if (input.integrity !== undefined && input.integrity !== 'ok')
    return { ok: false, reason: 'corrupted-snapshot' }
  let withdrawal: WorkflowHandoffWithdrawal
  try {
    withdrawal = validateHandoffWithdrawal(input.withdrawal)
  } catch {
    return { ok: false, reason: 'invalid-withdrawal' }
  }
  if (target.handoff === undefined) return { ok: false, reason: 'no-contract' }
  const expectedContract = `${input.projectId}:${target.packetSha256}`
  if (
    target.handoff.contractId !== expectedContract ||
    withdrawal.contractId !== target.handoff.contractId ||
    withdrawal.packetSha256 !== target.packetSha256
  )
    return { ok: false, reason: 'mismatch' }
  const existing = target.handoff.withdrawal
  if (
    existing !== undefined &&
    existing.contractId === withdrawal.contractId &&
    existing.packetSha256 === withdrawal.packetSha256 &&
    existing.withdrawnAt >= withdrawal.withdrawnAt
  )
    return { ok: true, releases: [...entries] }
  const stored: WorkflowHandoffWithdrawal = {
    ...withdrawal,
    importedAt: new Date(input.importedAt ?? new Date()).toISOString(),
  }
  const handoff: WorkflowReleaseHandoff = { ...target.handoff, withdrawal: stored }
  return {
    ok: true,
    releases: entries.map((entry) => (entry === target ? { ...target, handoff } : entry)),
  }
}
