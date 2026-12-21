import { beforeEach, describe, expect, it, vi } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import type { ProjectStructure } from './projectStructure'
import { sha256Bytes } from './releases'
import { makeRelease } from './__fixtures__/release'
import { buildReviewKit, reviewKitFilename, type ReviewKitManifest } from './reviewKit'
import { validateHandoffContract } from './workflowHandoff'
import { inspectProductionPacket, type PacketIntegrityReport } from '../ui/verifyProductionPacket'

vi.mock('../ui/verifyProductionPacket', () => ({ inspectProductionPacket: vi.fn() }))

const inspect = vi.mocked(inspectProductionPacket)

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
          ],
        },
      ],
    },
  ],
}

const scene = {
  parts: [{ id: 'b_1', kind: 'board' }],
  components: [{ id: 'cmp_1', kind: 'carcase' }],
  materials: {},
  hardware: [],
  joints: [],
}

const report: PacketIntegrityReport = {
  schemaVersion: 1,
  status: 'passed',
  checkedFiles: 14,
  checkedOperations: 8,
  findings: [],
  scope: 'Test scope',
  limitations: ['Not a signature'],
}

async function setup(
  overrides: {
    projectName?: string
    projectFile?: string
    integrity?: PacketIntegrityReport
    recordedPacketSha256?: string
    liveSource?: string
  } = {},
) {
  const packet = new TextEncoder().encode('packet-bytes')
  const packetHash = await sha256Bytes(packet)
  const name = overrides.projectName ?? 'Kitchen'
  const sourceText = JSON.stringify({
    scene,
    projectName: name,
    hardwareLibrary: {},
    materialLibrary: {},
  })
  const sourceHash = await sha256Bytes(new TextEncoder().encode(sourceText))
  const release = await makeRelease({
    id: 'rel_1',
    packetSha256: overrides.recordedPacketSha256 ?? packetHash,
    source: sourceText,
  })
  const projectFile =
    overrides.projectFile ??
    JSON.stringify({
      version: 43,
      name,
      project,
      releases: [{ id: 'rel_1', revision: 1, packetSha256: release.packetSha256 }],
    })
  inspect.mockResolvedValue({
    integrity: overrides.integrity ?? report,
    files: {
      'manifest.json': new TextEncoder().encode(
        JSON.stringify({ schemaVersion: 1, sourceSha256: sourceHash }),
      ),
    },
  })
  const result = await buildReviewKit({
    release,
    packet,
    project,
    projectFile,
    fileFormatVersion: 43,
    appVersion: '0.0.0',
    liveSource: 'liveSource' in overrides ? overrides.liveSource : sourceText,
    generatedAt: new Date('2026-12-21T00:00:00.000Z'),
  })
  return { packet, packetHash, release, projectFile, result }
}

beforeEach(() => inspect.mockReset())

describe('shop-floor review kit', () => {
  it('packs the project file, packet, release record, handoff, verification report and digest manifest', async () => {
    const { result, packet, packetHash, release, projectFile } = await setup()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const sha12 = packetHash.slice(0, 12)
    const files = unzipSync(result.bytes)
    expect(Object.keys(files).sort()).toEqual(
      [
        '01-project/Kitchen-review.zimmu',
        `02-packet/production-packet-${sha12}.zip`,
        `03-release/production-release-${sha12}.json`,
        `04-handoff/handoff-${sha12}.json`,
        '05-evidence/production-packet-integrity.json',
        'review-kit-manifest.json',
      ].sort(),
    )
    expect(strFromU8(files['01-project/Kitchen-review.zimmu'])).toBe(projectFile)
    expect(Array.from(files[`02-packet/production-packet-${sha12}.zip`])).toEqual(
      Array.from(packet),
    )
    expect(
      JSON.parse(strFromU8(files[`03-release/production-release-${sha12}.json`])),
    ).toEqual(release.assessment)
    const contract = await validateHandoffContract(
      JSON.parse(strFromU8(files[`04-handoff/handoff-${sha12}.json`])),
    )
    expect(contract.contractId).toBe(`project_1:${packetHash}`)
    expect(contract.items).toHaveLength(1)
    expect(JSON.parse(strFromU8(files['05-evidence/production-packet-integrity.json']))).toEqual(
      report,
    )
    const manifest = JSON.parse(strFromU8(files['review-kit-manifest.json'])) as ReviewKitManifest
    expect(manifest).toMatchObject({
      schemaVersion: 1,
      kind: 'review-kit',
      generatedAt: '2026-12-21T00:00:00.000Z',
      project: { id: 'project_1', name: 'Kitchen' },
      release: {
        id: 'rel_1',
        revision: 1,
        releasedBy: 'Sam Designer',
        packetSha256: packetHash,
      },
      contractId: contract.contractId,
      verification: { status: 'passed', checkedFiles: 14, checkedOperations: 8 },
      digests: {
        packetZip: packetHash,
        releaseInProjectFile: packetHash,
        releaseRecord: packetHash,
        handoffRelease: packetHash,
        handoffPacket: packetHash,
      },
      workingSourceMatchesRelease: true,
    })
    expect(manifest.files).toHaveLength(5)
    for (const entry of manifest.files) {
      const bytes = files[entry.path]
      expect(bytes).toBeDefined()
      expect(entry.bytes).toBe(bytes.byteLength)
      expect(entry.sha256).toBe(await sha256Bytes(bytes))
    }
    expect(result.manifest).toEqual(manifest)
  })

  it('flags a working project that changed after the release was recorded', async () => {
    const { result } = await setup({ liveSource: '{"changed":true}' })
    expect(result.ok && result.manifest.workingSourceMatchesRelease).toBe(false)
  })

  it('leaves the working-source comparison unknown without a live source', async () => {
    const { result } = await setup({ liveSource: undefined })
    expect(result.ok && result.manifest.workingSourceMatchesRelease).toBeNull()
  })

  it('refuses a packet that does not pass integrity verification', async () => {
    const { result } = await setup({ integrity: { ...report, status: 'unassessed' } })
    expect(result).toEqual({ ok: false, reason: 'integrity-not-passed' })
  })

  it('refuses a packet that is not the one the release recorded', async () => {
    const { result } = await setup({ recordedPacketSha256: 'd'.repeat(64) })
    expect(result).toEqual({ ok: false, reason: 'packet-hash-mismatch' })
  })

  it('refuses a project file that does not hold this recorded release', async () => {
    const packetHash = await sha256Bytes(new TextEncoder().encode('packet-bytes'))
    const releaseEntry = { id: 'rel_1', revision: 1, packetSha256: packetHash }
    const invalidFiles = [
      '{',
      JSON.stringify({ version: 43, name: 'Kitchen', project }),
      JSON.stringify({ version: 43, name: 'Kitchen', project, releases: [] }),
      JSON.stringify({
        version: 43,
        name: 'Kitchen',
        project,
        releases: [{ ...releaseEntry, id: 'rel_other' }],
      }),
      JSON.stringify({
        version: 43,
        name: 'Kitchen',
        project,
        releases: [{ ...releaseEntry, packetSha256: 'c'.repeat(64) }],
      }),
      JSON.stringify({
        version: 43,
        name: 'Kitchen',
        project: { ...project, id: 'project_2' },
        releases: [releaseEntry],
      }),
    ]
    for (const projectFile of invalidFiles) {
      const { result } = await setup({ projectFile })
      expect(result).toEqual({ ok: false, reason: 'invalid-project-file' })
    }
  })

  it('replaces path-hostile project names in kit paths and filename', async () => {
    const { result } = await setup({ projectName: 'Kitchen / Pantry: 1' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const files = unzipSync(result.bytes)
    expect(Object.keys(files)).toContain('01-project/Kitchen - Pantry- 1-review.zimmu')
    expect(result.manifest.project.name).toBe('Kitchen / Pantry: 1')
    expect(reviewKitFilename('Kitchen / Pantry: 1', 2)).toBe('Kitchen - Pantry- 1-review-kit-r2.zip')
  })
})
