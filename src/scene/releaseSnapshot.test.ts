import { describe, expect, it } from 'vitest'
import { PRESET_MATERIALS } from './carcasePresets'
import { defaultProject } from './projectStructure'
import { openReleaseSnapshot } from './releaseSnapshot'
import { sha256Hex, type ProductionRelease } from './releases'
import { makeRelease } from './__fixtures__/release'

const scene = {
  parts: [],
  materials: { ...PRESET_MATERIALS },
  hardware: [],
  joints: [],
  components: [],
}
const project = defaultProject(scene, 'Kitchen')
const projectJson = JSON.stringify(project)
const camera = {
  position: { x: 0, y: 0, z: 0 },
  target: { x: 0, y: 0, z: 0 },
}
const options = {
  camera,
  fileFormatVersion: 43,
  appVersion: '0.0.0',
  now: new Date('2026-12-09T00:00:00.000Z'),
}

async function releaseWithSnapshot(): Promise<ProductionRelease> {
  const packet = 'a'.repeat(64)
  return makeRelease({
    packetSha256: packet,
    source: JSON.stringify({
      scene,
      projectName: 'Kitchen',
      hardwareLibrary: {},
      materialLibrary: scene.materials,
    }),
    handoff: {
      contractId: `project_test:${packet}`,
      exportedAt: '2026-12-09T00:00:00.000Z',
      receipts: [],
      projectSnapshot: {
        schemaVersion: 1,
        json: projectJson,
        sha256: await sha256Hex(projectJson),
      },
    },
  })
}

describe('openReleaseSnapshot', () => {
  it('restores a frozen snapshot as a new unsaved envelope without release state', async () => {
    const release = await releaseWithSnapshot()
    const result = await openReleaseSnapshot({ ...options, release })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.envelope.name).toBe('Kitchen')
    expect(result.envelope.version).toBe(43)
    expect(result.envelope.scene).toEqual(scene)
    expect(result.envelope.project).toEqual(project)
    expect(result.envelope.releases).toBeUndefined()
    expect(result.envelope.createdAt).toBe('2026-12-09T00:00:00.000Z')
    expect(result.materialLibrary).toEqual(scene.materials)
    expect(result.hardwareLibrary).toEqual({})
  })

  it('accepts an original handoff snapshot for an older release', async () => {
    const release = await releaseWithSnapshot()
    const withoutStored = {
      ...release,
      handoff: { ...release.handoff!, projectSnapshot: undefined },
    }
    const result = await openReleaseSnapshot({
      ...options,
      release: withoutStored,
      projectSnapshotJson: projectJson,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.envelope.project).toEqual(project)
  })

  it('refuses a missing or tampered snapshot', async () => {
    const release = await releaseWithSnapshot()
    expect(
      await openReleaseSnapshot({ ...options, release: { ...release, handoff: undefined } }),
    ).toEqual({
      ok: false,
      reason: 'no-snapshot',
    })
    const bad = {
      ...release,
      handoff: {
        ...release.handoff!,
        projectSnapshot: { ...release.handoff!.projectSnapshot!, sha256: '0'.repeat(64) },
      },
    }
    expect(await openReleaseSnapshot({ ...options, release: bad })).toEqual({
      ok: false,
      reason: 'invalid-snapshot',
    })
  })

  it('refuses a malformed frozen source', async () => {
    const release = await releaseWithSnapshot()
    expect(
      await openReleaseSnapshot({ ...options, release: { ...release, source: 'not json' } }),
    ).toEqual({ ok: false, reason: 'invalid-source' })
  })
})
