export const HANDOFF_RECEIPT_SCHEMA_VERSION = 1 as const
const HEX64 = /^[a-f0-9]{64}$/

export interface WorkflowHandoffReceipt {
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

/** Structural check for a workflow receipt. Authenticity requires transport/signature work later. */
export function validateHandoffReceipt(value: unknown): WorkflowHandoffReceipt {
  const root = recordAt(value, 'receipt')
  if (root.schemaVersion !== HANDOFF_RECEIPT_SCHEMA_VERSION)
    invalid('receipt.schemaVersion', 'must be 1')
  if (root.kind !== 'workflow-handoff-receipt') invalid('receipt.kind', 'has an unsupported value')
  const status = root.status as WorkflowHandoffReceipt['status']
  if (status !== 'registered' && status !== 'acknowledged' && status !== 'rejected')
    invalid('receipt.status', 'has an unsupported value')
  const receipt: WorkflowHandoffReceipt = {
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
