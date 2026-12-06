import type { ProjectStructure } from './projectStructure'
import { isReadable, sha256Bytes, sha256Hex, type ProductionRelease } from './releases'
import type { ProductionReleaseRecord } from '../ui/productionReleaseAssessment'
import { inspectProductionPacket } from '../ui/verifyProductionPacket'

export const HANDOFF_SCHEMA_VERSION = 1 as const
export const HANDOFF_RECEIPT_SCHEMA_VERSION = 1 as const
const HEX64 = /^[a-f0-9]{64}$/
const CUTLIST = /^\d{6}$/

export interface HandoffItem {
  itemId: string
  groupId: string
  jid: string | null
  cutlistNumber: string | null
  externalIdStatus: 'assigned' | 'unassigned'
  cabinetIds: string[]
  rootPartIds: string[]
  installationScope: 'per-item'
}

export interface HandoffContract {
  schemaVersion: 1
  kind: 'workflow-handoff-contract'
  contractId: string
  generatedAt: string
  status: 'candidate'
  release: {
    id: string
    revision: number
    releasedBy: string
    identity: 'self-declared'
    releasedAt: string
    packetSha256: string
    sourceSha256: string
    acknowledgedReviewItems: number
    assessment: ProductionReleaseRecord
  }
  packet: {
    filename: string
    bytes: number
    sha256: string
    manifestSchemaVersion: number
  }
  project: { id: string; name: string }
  projectSnapshot: { schemaVersion: 1; json: string; sha256: string }
  items: HandoffItem[]
  cutlistGroups: Array<{
    cutlistNumber: string
    itemIds: string[]
    productionScope: 'shared'
    installationScope: 'per-item'
  }>
  versions: {
    fileFormatVersion: number
    appVersion: string
    packetManifestSchemaVersion: number
    assessmentSchemaVersion: number
  }
  revision: { mode: 'initial' | 'revision'; previousPacketSha256: string | null }
  retry: { idempotencyKey: string; policy: 'reuse-contract-id' }
  receipt: {
    schemaVersion: 1
    acceptedStatuses: Array<'registered' | 'acknowledged' | 'rejected'>
    rule: 'current-only-on-matching-acknowledged-receipt'
  }
}

export interface HandoffReceipt {
  schemaVersion: 1
  kind: 'workflow-handoff-receipt'
  contractId: string
  packetSha256: string
  status: 'registered' | 'acknowledged' | 'rejected'
  workflowReleaseId?: string
  registeredAt: string
  acknowledgedAt?: string
  acknowledgedBy?: string
  failure?: { code: string; message: string }
}

export type HandoffRefusal =
  | 'unreadable-release'
  | 'packet-hash-mismatch'
  | 'invalid-manifest'
  | 'source-mismatch'
  | 'invalid-source'
  | 'invalid-assessment'
  | 'invalid-project-snapshot'
  | 'invalid-item'
  | 'invalid-cutlist'
  | 'invalid-revision'

export type BuildHandoffResult =
  | { ok: true; contract: HandoffContract }
  | { ok: false; reason: HandoffRefusal }

export interface BuildHandoffInput {
  release: ProductionRelease
  packet: Uint8Array
  project: ProjectStructure
  fileFormatVersion: number
  appVersion: string
  generatedAt?: Date
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const invalid = (path: string, message: string): never => {
  throw new Error(`${path}: ${message}`)
}

const recordAt = (value: unknown, path: string): Record<string, unknown> => {
  if (!isRecord(value)) return invalid(path, 'must be an object')
  return value
}

const stringAt = (value: unknown, path: string): string => {
  if (typeof value !== 'string' || value.trim() === '')
    return invalid(path, 'must be a non-empty string')
  return value
}

const hexAt = (value: unknown, path: string): string => {
  const text = stringAt(value, path).toLowerCase()
  if (!HEX64.test(text)) return invalid(path, 'must be a 64-character lowercase hex digest')
  return text
}

const arrayAt = (value: unknown, path: string): unknown[] => {
  if (!Array.isArray(value)) return invalid(path, 'must be an array')
  return value
}

const refuse = (reason: HandoffRefusal): BuildHandoffResult => ({ ok: false, reason })

/**
 * Builds an inspectable handoff contract for one recorded release. Pure apart from the async
 * digests and the existing ZIP inspector: it never writes to the scene, file or workflow system.
 */
export async function buildHandoffContract(input: BuildHandoffInput): Promise<BuildHandoffResult> {
  const { release, packet, project } = input
  if (!isReadable(release)) return refuse('unreadable-release')
  const { assessment } = release
  if (
    assessment.schemaVersion !== 1 ||
    assessment.formalApproval !== 'not-recorded' ||
    assessment.packetSha256.toLowerCase() !== release.packetSha256.toLowerCase() ||
    assessment.status === 'blocked' ||
    assessment.findings.some((finding) => finding.category === 'blocker')
  )
    return refuse('invalid-assessment')

  const packetHash = await sha256Bytes(packet)
  if (packetHash !== release.packetSha256.toLowerCase()) return refuse('packet-hash-mismatch')

  const inspected = await inspectProductionPacket(packet)
  if (inspected.integrity.status !== 'passed' || !inspected.files?.['manifest.json'])
    return refuse('invalid-manifest')
  let manifest: Record<string, unknown>
  try {
    manifest = recordAt(
      JSON.parse(new TextDecoder().decode(inspected.files['manifest.json'])),
      'manifest',
    )
  } catch {
    return refuse('invalid-manifest')
  }
  if (
    stringAt(manifest.sourceSha256, 'manifest.sourceSha256') !== release.sourceSha256.toLowerCase()
  )
    return refuse('source-mismatch')

  let source: Record<string, unknown>
  try {
    source = recordAt(JSON.parse(release.source), 'release.source')
  } catch {
    return refuse('invalid-source')
  }
  const sourceScene = recordAt(source.scene, 'release.source.scene')
  const sceneParts = arrayAt(sourceScene.parts, 'release.source.scene.parts')
  const sceneComponents = arrayAt(sourceScene.components, 'release.source.scene.components')
  const projectName = stringAt(source.projectName, 'release.source.projectName')

  const projectSnapshotJson = JSON.stringify(project)
  const projectSnapshot = {
    schemaVersion: HANDOFF_SCHEMA_VERSION,
    json: projectSnapshotJson,
    sha256: await sha256Hex(projectSnapshotJson),
  }
  if (stringAt(project.id, 'project.id').trim() === '') return refuse('invalid-project-snapshot')

  const componentIds = new Set(
    sceneComponents
      .filter(isRecord)
      .map((component) => component.id)
      .filter((id): id is string => typeof id === 'string'),
  )
  const carcaseIds = new Set(
    sceneComponents
      .filter((component) => isRecord(component) && component.kind === 'carcase')
      .map((component) => (component as Record<string, unknown>).id)
      .filter((id): id is string => typeof id === 'string'),
  )
  const partIds = new Set(
    sceneParts
      .filter(isRecord)
      .map((part) => part.id)
      .filter((id): id is string => typeof id === 'string'),
  )

  const items: HandoffItem[] = []
  const groups = new Map<string, string[]>()
  for (const area of project.areas ?? []) {
    for (const room of area.rooms ?? []) {
      for (const item of room.items ?? []) {
        if (stringAt(item.id, 'item.id').trim() === '') return refuse('invalid-item')
        const jid = item.jid === undefined ? null : stringAt(item.jid, `item ${item.id}.jid`)
        const cutlist =
          item.cutlistNumber === undefined
            ? null
            : stringAt(item.cutlistNumber, `item ${item.id}.cutlistNumber`)
        if (cutlist !== null && !CUTLIST.test(cutlist)) return refuse('invalid-cutlist')
        const cabinetIds = (item.rootComponentIds ?? []).filter((id) => carcaseIds.has(id))
        const rootPartIds = item.rootPartIds ?? []
        if (
          (item.rootComponentIds ?? []).some((id) => !componentIds.has(id)) ||
          rootPartIds.some((id) => !partIds.has(id))
        )
          return refuse('invalid-item')
        items.push({
          itemId: item.id,
          groupId: item.id,
          jid,
          cutlistNumber: cutlist,
          externalIdStatus: jid !== null && cutlist !== null ? 'assigned' : 'unassigned',
          cabinetIds,
          rootPartIds,
          installationScope: 'per-item',
        })
        if (cutlist !== null) groups.set(cutlist, [...(groups.get(cutlist) ?? []), item.id])
      }
    }
  }

  const { mode, beforeSha256 } = release.assessment.revision
  if ((mode === 'initial') !== (beforeSha256 === null)) return refuse('invalid-revision')
  const previousPacketSha256 =
    beforeSha256 === null ? null : hexAt(beforeSha256, 'assessment.revision.beforeSha256')

  const contract: HandoffContract = {
    schemaVersion: HANDOFF_SCHEMA_VERSION,
    kind: 'workflow-handoff-contract',
    contractId: `${project.id}:${release.packetSha256.toLowerCase()}`,
    generatedAt: new Date(input.generatedAt ?? new Date()).toISOString(),
    status: 'candidate',
    release: {
      id: release.id,
      revision: release.revision,
      releasedBy: release.releasedBy,
      identity: 'self-declared',
      releasedAt: release.releasedAt,
      packetSha256: release.packetSha256.toLowerCase(),
      sourceSha256: release.sourceSha256.toLowerCase(),
      acknowledgedReviewItems: release.acknowledgedReviewItems ?? 0,
      assessment: release.assessment,
    },
    packet: {
      filename: `production-packet-${release.packetSha256.slice(0, 12)}.zip`,
      bytes: packet.byteLength,
      sha256: packetHash,
      manifestSchemaVersion: Number(manifest.schemaVersion),
    },
    project: { id: project.id, name: projectName },
    projectSnapshot,
    items,
    cutlistGroups: [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cutlistNumber, itemIds]) => ({
        cutlistNumber,
        itemIds,
        productionScope: 'shared' as const,
        installationScope: 'per-item' as const,
      })),
    versions: {
      fileFormatVersion: input.fileFormatVersion,
      appVersion: input.appVersion,
      packetManifestSchemaVersion: Number(manifest.schemaVersion),
      assessmentSchemaVersion: release.assessment.schemaVersion,
    },
    revision: { mode, previousPacketSha256 },
    retry: {
      idempotencyKey: `${project.id}:${release.packetSha256.toLowerCase()}`,
      policy: 'reuse-contract-id',
    },
    receipt: {
      schemaVersion: HANDOFF_RECEIPT_SCHEMA_VERSION,
      acceptedStatuses: ['registered', 'acknowledged', 'rejected'],
      rule: 'current-only-on-matching-acknowledged-receipt',
    },
  }
  await validateHandoffContract(contract)
  return { ok: true, contract }
}

/** Structural and hash check for a handoff loaded from JSON or supplied over an untrusted boundary. */
export async function validateHandoffContract(value: unknown): Promise<HandoffContract> {
  const root = recordAt(value, 'handoff')
  if (root.schemaVersion !== HANDOFF_SCHEMA_VERSION) invalid('handoff.schemaVersion', 'must be 1')
  if (root.kind !== 'workflow-handoff-contract') invalid('handoff.kind', 'has an unsupported value')
  const contractId = stringAt(root.contractId, 'handoff.contractId')
  if (root.generatedAt === undefined || !Number.isFinite(Date.parse(String(root.generatedAt))))
    invalid('handoff.generatedAt', 'must be a valid date')
  if (root.status !== 'candidate') invalid('handoff.status', 'must be candidate')
  const release = recordAt(root.release, 'handoff.release')
  const packet = recordAt(root.packet, 'handoff.packet')
  const packetHash = hexAt(packet.sha256, 'handoff.packet.sha256')
  if (hexAt(release.packetSha256, 'handoff.release.packetSha256') !== packetHash)
    invalid('handoff.release.packetSha256', 'must match the packet hash')
  const snapshot = recordAt(root.projectSnapshot, 'handoff.projectSnapshot')
  if (snapshot.schemaVersion !== HANDOFF_SCHEMA_VERSION)
    invalid('handoff.projectSnapshot.schemaVersion', 'must be 1')
  const snapshotJson = stringAt(snapshot.json, 'handoff.projectSnapshot.json')
  if (hexAt(snapshot.sha256, 'handoff.projectSnapshot.sha256') !== (await sha256Hex(snapshotJson)))
    invalid('handoff.projectSnapshot.sha256', 'does not match projectSnapshot.json')
  if (!Number.isSafeInteger(packet.bytes) || (packet.bytes as number) < 0)
    invalid('handoff.packet.bytes', 'must be a nonnegative integer')
  arrayAt(root.items, 'handoff.items').map((item, index) => {
    const path = `handoff.items[${index}]`
    const value = recordAt(item, path)
    return {
      itemId: stringAt(value.itemId, `${path}.itemId`),
      groupId: stringAt(value.groupId, `${path}.groupId`),
      jid: nullableString(value.jid, `${path}.jid`),
      cutlistNumber: nullableString(value.cutlistNumber, `${path}.cutlistNumber`),
      externalIdStatus:
        value.externalIdStatus === 'assigned' || value.externalIdStatus === 'unassigned'
          ? value.externalIdStatus
          : invalid(`${path}.externalIdStatus`, 'has an unsupported value'),
      cabinetIds: arrayAt(value.cabinetIds, `${path}.cabinetIds`).map((id) =>
        stringAt(id, `${path}.cabinetIds[]`),
      ),
      rootPartIds: arrayAt(value.rootPartIds, `${path}.rootPartIds`).map((id) =>
        stringAt(id, `${path}.rootPartIds[]`),
      ),
      installationScope: 'per-item' as const,
    }
  })
  const retry = recordAt(root.retry, 'handoff.retry')
  if (stringAt(retry.idempotencyKey, 'handoff.retry.idempotencyKey') !== contractId)
    invalid('handoff.retry.idempotencyKey', 'must equal contractId')
  if (retry.policy !== 'reuse-contract-id')
    invalid('handoff.retry.policy', 'has an unsupported value')
  const receipt = recordAt(root.receipt, 'handoff.receipt')
  if (receipt.schemaVersion !== HANDOFF_RECEIPT_SCHEMA_VERSION)
    invalid('handoff.receipt.schemaVersion', 'must be 1')
  if (receipt.rule !== 'current-only-on-matching-acknowledged-receipt')
    invalid('handoff.receipt.rule', 'has an unsupported value')
  return value as unknown as HandoffContract
}

const nullableString = (value: unknown, path: string): string | null =>
  value === null ? null : stringAt(value, path)

/** Structural check for a workflow receipt. Authenticity requires transport/signature work later. */
export function validateHandoffReceipt(value: unknown): HandoffReceipt {
  const root = recordAt(value, 'receipt')
  if (root.schemaVersion !== HANDOFF_RECEIPT_SCHEMA_VERSION)
    invalid('receipt.schemaVersion', 'must be 1')
  if (root.kind !== 'workflow-handoff-receipt') invalid('receipt.kind', 'has an unsupported value')
  const status = root.status as HandoffReceipt['status']
  if (status !== 'registered' && status !== 'acknowledged' && status !== 'rejected')
    invalid('receipt.status', 'has an unsupported value')
  const receipt: HandoffReceipt = {
    schemaVersion: HANDOFF_RECEIPT_SCHEMA_VERSION,
    kind: 'workflow-handoff-receipt',
    contractId: stringAt(root.contractId, 'receipt.contractId'),
    packetSha256: hexAt(root.packetSha256, 'receipt.packetSha256'),
    status,
    registeredAt: stringAt(root.registeredAt, 'receipt.registeredAt'),
  }
  if (root.workflowReleaseId !== undefined)
    receipt.workflowReleaseId = stringAt(root.workflowReleaseId, 'receipt.workflowReleaseId')
  if (root.acknowledgedAt !== undefined)
    receipt.acknowledgedAt = stringAt(root.acknowledgedAt, 'receipt.acknowledgedAt')
  if (root.acknowledgedBy !== undefined)
    receipt.acknowledgedBy = stringAt(root.acknowledgedBy, 'receipt.acknowledgedBy')
  if (root.failure !== undefined) {
    const failure = recordAt(root.failure, 'receipt.failure')
    receipt.failure = {
      code: stringAt(failure.code, 'receipt.failure.code'),
      message: stringAt(failure.message, 'receipt.failure.message'),
    }
  }
  return receipt
}
