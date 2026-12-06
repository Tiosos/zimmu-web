import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectStructure } from './projectStructure'
import { sha256Bytes, sha256Hex } from './releases'
import { readyAssessment } from './__fixtures__/release'
import {
  buildHandoffContract,
  validateHandoffContract,
  validateHandoffReceipt,
  type HandoffContract,
} from './workflowHandoff'
import { inspectProductionPacket } from '../ui/verifyProductionPacket'

vi.mock('../ui/verifyProductionPacket', () => ({ inspectProductionPacket: vi.fn() }))

const scene = {
  parts: [{ id: 'b_1', kind: 'board' }],
  components: [
    { id: 'cmp_1', kind: 'carcase' },
    { id: 'cmp_2', kind: 'carcase' },
  ],
  materials: {},
  hardware: [],
  joints: [],
}

const project: ProjectStructure = {
  id: 'project_1',
  areas: [
    {
      id: 'area_1',
      name: 'Area',
      rooms: [
        {
          id: 'room_1',
          name: 'Room',
          items: [
            {
              id: 'item_1',
              name: 'Kitchen',
              jid: 'J-100',
              cutlistNumber: '000123',
              rootComponentIds: ['cmp_1'],
              rootPartIds: ['b_1'],
            },
            {
              id: 'item_2',
              name: 'Pantry',
              rootComponentIds: ['cmp_2'],
              rootPartIds: [],
            },
          ],
        },
      ],
    },
  ],
}

const inspect = vi.mocked(inspectProductionPacket)

async function setup(
  overrides: {
    project?: ProjectStructure
    source?: string
    packetBytes?: Uint8Array
    recordedPacketSha256?: string
    generatedAt?: Date
    assessment?: ReturnType<typeof readyAssessment>
    manifestSource?: (source: string) => Promise<string>
  } = {},
) {
  const packet = overrides.packetBytes ?? new TextEncoder().encode('packet-bytes')
  const packetHash = await sha256Bytes(packet)
  const source =
    overrides.source ??
    JSON.stringify({
      scene,
      projectName: 'Kitchen',
      hardwareLibrary: {},
      materialLibrary: {},
    })
  const sourceHash = await sha256Hex(source)
  const recordedHash = overrides.recordedPacketSha256 ?? packetHash
  const assessment = overrides.assessment ?? readyAssessment(recordedHash)
  const release = {
    id: 'rel_1',
    revision: 1,
    releasedBy: 'Sam Designer',
    identity: 'self-declared' as const,
    releasedAt: '2026-12-07T00:00:00.000Z',
    packetSha256: recordedHash,
    sourceSha256: sourceHash,
    assessment,
    source,
  }
  inspect.mockResolvedValue({
    integrity: { status: 'passed' } as never,
    files: {
      'manifest.json': new TextEncoder().encode(
        JSON.stringify({
          schemaVersion: 1,
          sourceSha256: overrides.manifestSource
            ? await overrides.manifestSource(source)
            : sourceHash,
        }),
      ),
    },
  })
  const result = await buildHandoffContract({
    release,
    packet,
    project: overrides.project ?? project,
    generatedAt: overrides.generatedAt,
    fileFormatVersion: 43,
    appVersion: '0.0.0',
  })
  return { packet, release, sourceHash, result }
}

beforeEach(() => inspect.mockReset())

describe('workflow handoff contract', () => {
  it('builds a candidate contract with frozen project identity and cutlist groups', async () => {
    const { result, sourceHash } = await setup()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const contract = result.contract
    expect(contract.schemaVersion).toBe(1)
    expect(contract.status).toBe('candidate')
    expect(contract.release.sourceSha256).toBe(sourceHash)
    expect(contract.projectSnapshot.json).toBe(JSON.stringify(project))
    expect(contract.projectSnapshot.sha256).toBe(await sha256Hex(JSON.stringify(project)))
    expect(contract.items).toHaveLength(2)
    expect(contract.items[0]).toMatchObject({
      itemId: 'item_1',
      groupId: 'item_1',
      jid: 'J-100',
      cutlistNumber: '000123',
      externalIdStatus: 'assigned',
      cabinetIds: ['cmp_1'],
      rootPartIds: ['b_1'],
    })
    expect(contract.items[1]).toMatchObject({ externalIdStatus: 'unassigned', cutlistNumber: null })
    expect(contract.cutlistGroups).toEqual([
      {
        cutlistNumber: '000123',
        itemIds: ['item_1'],
        productionScope: 'shared',
        installationScope: 'per-item',
      },
    ])
    expect(contract.receipt.rule).toBe('current-only-on-matching-acknowledged-receipt')
    await expect(validateHandoffContract(JSON.parse(JSON.stringify(contract)))).resolves.toEqual(
      contract,
    )
  })

  it('keeps contractId stable across repeated exports but changes it for a new packet', async () => {
    const first = await setup({ generatedAt: new Date('2026-12-07T00:00:00.000Z') })
    const second = await setup({ generatedAt: new Date('2026-12-07T01:00:00.000Z') })
    expect(first.result.ok && second.result.ok).toBe(true)
    if (!first.result.ok || !second.result.ok) return
    expect(first.result.contract.contractId).toBe(second.result.contract.contractId)
    expect(first.result.contract.retry.idempotencyKey).toBe(first.result.contract.contractId)
    expect(first.result.contract.generatedAt).not.toBe(second.result.contract.generatedAt)

    const other = await setup({ packetBytes: new TextEncoder().encode('other-packet') })
    expect(other.result.ok).toBe(true)
    if (!other.result.ok) return
    expect(other.result.contract.contractId).not.toBe(first.result.contract.contractId)
  })

  it('groups several items under one six-digit cutlist with per-item installation', async () => {
    const twin: ProjectStructure = {
      ...project,
      areas: [
        {
          ...project.areas[0],
          rooms: [
            {
              ...project.areas[0].rooms[0],
              items: [
                project.areas[0].rooms[0].items[0],
                {
                  ...project.areas[0].rooms[0].items[0],
                  id: 'item_3',
                  name: 'Island',
                  rootComponentIds: ['cmp_2'],
                  rootPartIds: [],
                },
              ],
            },
          ],
        },
      ],
    }
    const { result } = await setup({ project: twin })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.contract.cutlistGroups).toEqual([
      {
        cutlistNumber: '000123',
        itemIds: ['item_1', 'item_3'],
        productionScope: 'shared',
        installationScope: 'per-item',
      },
    ])
  })

  it('refuses a packet hash mismatch', async () => {
    const { result } = await setup({ recordedPacketSha256: 'd'.repeat(64) })
    expect(result).toMatchObject({ ok: false, reason: 'packet-hash-mismatch' })
  })

  it('refuses a manifest source mismatch', async () => {
    const { result } = await setup({ manifestSource: async () => 'b'.repeat(64) })
    expect(result).toMatchObject({ ok: false, reason: 'source-mismatch' })
  })

  it('refuses a blocked assessment', async () => {
    const packet = new TextEncoder().encode('packet-bytes')
    const hash = await sha256Bytes(packet)
    const blocked = { ...readyAssessment(hash), status: 'blocked' as const }
    const { result } = await setup({ assessment: blocked })
    expect(result).toMatchObject({ ok: false, reason: 'invalid-assessment' })
  })

  it('refuses a root id missing from the frozen scene', async () => {
    const stale: ProjectStructure = {
      ...project,
      areas: [
        {
          ...project.areas[0],
          rooms: [
            {
              ...project.areas[0].rooms[0],
              items: [{ ...project.areas[0].rooms[0].items[0], rootComponentIds: ['cmp_ghost'] }],
            },
          ],
        },
      ],
    }
    const { result } = await setup({ project: stale })
    expect(result).toMatchObject({ ok: false, reason: 'invalid-item' })
  })

  it('rejects a tampered project snapshot on validation', async () => {
    const { result } = await setup()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const edited = JSON.parse(JSON.stringify(result.contract)) as HandoffContract
    edited.projectSnapshot.json = JSON.stringify({ ...project, id: 'project_tampered' })
    await expect(validateHandoffContract(edited)).rejects.toThrow(/projectSnapshot\.sha256/)
  })

  it('validates receipt status and matching fields', async () => {
    const { result } = await setup()
    if (!result.ok) throw new Error('expected a contract')
    const contract = result.contract
    const receipt = {
      schemaVersion: 1,
      kind: 'workflow-handoff-receipt',
      contractId: contract.contractId,
      packetSha256: contract.release.packetSha256,
      status: 'acknowledged',
      registeredAt: '2026-12-07T01:00:00.000Z',
    }
    expect(validateHandoffReceipt(receipt)).toMatchObject({ status: 'acknowledged' })
    expect(() => validateHandoffReceipt({ ...receipt, status: 'current' })).toThrowError(
      /receipt\.status/,
    )
    expect(() => validateHandoffReceipt({ ...receipt, packetSha256: 'c'.repeat(64) })).not.toThrow()
  })
})
