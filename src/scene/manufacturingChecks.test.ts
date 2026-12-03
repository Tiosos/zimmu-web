import { describe, expect, it } from 'vitest'
import { manufacturingChecks } from './manufacturingChecks'
import { manufacturingParts, type ManufacturingBoard } from './manufacturingPart'
import { manufacturingProject } from './__fixtures__/manufacturingProject'
import { machiningProject } from './__fixtures__/machiningProject'
import { createReadinessSnapshot } from './readinessSnapshot'
import { FILE_FORMAT_VERSION, parseFile } from './useFile'
import { defaultProject } from './projectStructure'
import type { BoardPart, CarcaseComponent } from './types'

const sceneOf = () => {
  const scene = manufacturingProject()
  scene.parts = scene.parts.filter((p) => p.id === 'manual-board' || p.kind === 'cylinder')
  return scene
}
const reportOf = (scene = sceneOf()) =>
  manufacturingChecks(manufacturingParts(scene.parts, scene.materials, scene.components))
const boardOf = (scene: ReturnType<typeof sceneOf>) => scene.parts[0] as BoardPart
const codes = (scene: ReturnType<typeof sceneOf>) => reportOf(scene).findings.map((f) => f.code)

describe('shared record manufacturing checks', () => {
  it.each(['toString', 'constructor', '__proto__'])(
    'does not resolve inherited material names: %s',
    (name) => {
      const scene = sceneOf()
      const round = scene.parts.find((p) => p.kind === 'cylinder')!
      round.material = name
      scene.parts = [round]
      expect(reportOf(scene).findings.map((f) => f.code)).toEqual(['stock-unresolved'])
      const snapshot = createReadinessSnapshot(scene, 'Inherited name')
      expect(snapshot.manufacturing.findings.map((f) => f.code)).toEqual(['stock-unresolved'])
    },
  )

  it('allows resolved solid and round stock, excludes prices and placement, and checks hidden parts', () => {
    const scene = sceneOf()
    expect(reportOf(scene).findings).toEqual([])
    const before = reportOf(scene)
    scene.parts.forEach((p) => {
      p.visible = false
      p.position.x += 1000
    })
    scene.materials['18mm Ply'].costPerM2 = 999
    expect(reportOf(scene)).toEqual(before)
    expect(before.checkedParts).toBe(scene.parts.length)
    expect(before.unassessed).toContain('Machine operation compatibility')
    expect(before.unassessed).toContain(
      'Cut interactions involving bevelled edges or round-stock notches',
    )
    expect(before.unassessed).not.toContain('Non-finite box cut geometry')
    expect(before.unassessed).toHaveLength(6)
    expect(before.unassessed).not.toContain(
      'Drilling intersections with bevelled edges (mitre and angled end cuts)',
    )
    expect(before.unassessed).not.toContain('Drilling intersections with round stock')
    boardOf(scene).width = NaN
    expect(codes(scene)).toContain('part-size')
    expect(codes(scene)).toContain('cut-size')
  })
  it('reports missing stock, wrong uses and mismatched thickness without discarding explicit overrides', () => {
    const scene = sceneOf()
    const board = boardOf(scene)
    board.material = 'unknown'
    expect(codes(scene)).toContain('stock-unresolved')
    expect(codes(scene)).toContain('stock-thickness')
    board.material = '18mm Ply'
    board.thickness = 20
    expect(codes(scene)).toContain('thickness-mismatch')
    board.overrides = { thickness: 20 }
    expect(codes(scene)).not.toContain('thickness-mismatch')
    board.overrides.thickness = NaN
    expect(codes(scene)).toContain('thickness-mismatch')
    scene.materials[board.material].use = 'edge'
    expect(codes(scene)).toContain('stock-use')
  })
  it.each([0, -1, NaN, Infinity])(
    'rejects invalid sheet, thickness and round dimensions: %s',
    (value) => {
      const scene = sceneOf()
      const material = scene.materials[boardOf(scene).material]
      material.sheet = { length: value, width: 1200 }
      material.thickness = value
      const round = scene.parts.find((p) => p.kind === 'cylinder')!
      round.length = value
      expect(codes(scene)).toEqual(
        expect.arrayContaining(['sheet-size', 'stock-thickness', 'part-size']),
      )
    },
  )
  it('retains requested unresolved cabinet edges and respects explicit bare overrides', () => {
    const scene = manufacturingProject()
    const cabinet = scene.components[0] as CarcaseComponent
    cabinet.params.edgeMaterial = 'Missing tape'
    const parts = scene.parts.filter((p) => p.parentId === cabinet.id && p.kind === 'board')
    const records = manufacturingParts(
      parts,
      scene.materials,
      scene.components,
    ) as ManufacturingBoard[]
    expect(
      records.some((p) => p.requestedEdgeStock.some((e) => e.material === 'Missing tape')),
    ).toBe(true)
    expect(records.every((p) => !p.edgeMaterials.includes('Missing tape'))).toBe(true)
    expect(manufacturingChecks(records).findings.some((f) => f.code === 'edge-stock')).toBe(true)
    const board = parts[0] as BoardPart
    board.edgeBanding = { x0: null, x1: null, y0: null, y1: null }
    const r = manufacturingParts(
      [board],
      scene.materials,
      scene.components,
    )[0] as ManufacturingBoard
    expect(r.requestedEdgeStock).toEqual([])
  })
  it('resolves explicitly defined prototype-like stock and edge names after library merging', () => {
    const scene = sceneOf()
    const board = boardOf(scene)
    board.material = '__proto__'
    board.edgeBanding = { x0: 'toString' }
    scene.materials = JSON.parse(
      '{"__proto__":{"thickness":18},"toString":{"thickness":2,"use":"edge"},"Oak":{"costPerM":5}}',
    )
    expect(createReadinessSnapshot(scene, 'Explicit names').manufacturing.findings).toEqual([])
  })

  it('rejects unknown, wrong-use and invalid edge stock, preserving failed cut sizes', () => {
    const scene = sceneOf()
    delete scene.materials.Tape
    expect(codes(scene)).toContain('edge-stock')
    expect(codes(scene)).toContain('cut-size')
    scene.materials.Tape = { thickness: 2 }
    expect(codes(scene)).toContain('edge-stock')
    scene.materials.Tape = { thickness: Infinity, use: 'edge' }
    expect(codes(scene)).toContain('edge-stock')
    expect(codes(scene)).toContain('cut-size')
    scene.materials.Tape.thickness = 1000
    expect(codes(scene)).toContain('cut-size')
  })
  it('scopes duplicate labels to cabinet or assembly and retains all part IDs', () => {
    const scene = sceneOf()
    const p = boardOf(scene)
    p.parentId = 'cabinet-0'
    p.label = 'Panel'
    const other = { ...structuredClone(p), id: 'second', label: ' Panel ' }
    scene.parts.push(other)
    const finding = reportOf(scene).findings.find((f) => f.code === 'label-duplicate')!
    expect(finding.targets.map((t) => t.id)).toEqual([p.id, other.id])
    expect(finding.targets.every((t) => t.cabinetId === 'cabinet-0')).toBe(true)
    scene.components.push({
      kind: 'group',
      id: 'nested',
      label: 'Nested',
      parentId: 'cabinet-0',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      rotationOrder: 'XYZ',
      visible: true,
    })
    other.parentId = 'nested'
    expect(codes(scene)).toContain('label-duplicate')
    other.parentId = 'cabinet-1'
    expect(codes(scene)).not.toContain('label-duplicate')
    p.parentId = 'assembly'
    other.parentId = 'assembly'
    expect(codes(scene)).toContain('label-duplicate')
    other.parentId = 'other-assembly'
    expect(codes(scene)).not.toContain('label-duplicate')
    p.parentId = null
    other.parentId = null
    expect(codes(scene)).toContain('label-duplicate')
    other.label = 'panel'
    expect(codes(scene)).not.toContain('label-duplicate')
    p.label = '  '
    expect(codes(scene)).toContain('label-empty')
  })
  it('uses effective library definitions and freezes targets/stock before later edits', () => {
    const scene = sceneOf()
    const material = boardOf(scene).material
    const definition = structuredClone(scene.materials[material])
    delete scene.materials[material]
    const library = { [material]: definition }
    const snapshot = createReadinessSnapshot(scene, 'A', new Date('2026-10-03'), library)
    expect(snapshot.manufacturing.findings).toEqual([])
    definition.thickness = 90
    boardOf(scene).label = 'Changed'
    expect(snapshot.manufacturing.findings).toEqual([])
    expect(
      createReadinessSnapshot(scene, 'A', new Date(), library).manufacturing.findings.map(
        (f) => f.code,
      ),
    ).toContain('thickness-mismatch')
    const records = manufacturingParts(scene.parts, scene.materials, scene.components)
    const r = records[0] as ManufacturingBoard
    r.requestedEdgeStock[0].stock.thickness = 999
    expect(scene.materials.Tape.thickness).toBe(2)
  })
  it('retains findings and stable references through save/reopen without truncation', () => {
    const scene = sceneOf()
    boardOf(scene).thickness = 19
    const before = reportOf(scene)
    const parsed = parseFile(
      JSON.stringify({
        version: FILE_FORMAT_VERSION,
        name: 'Checks',
        appVersion: '0',
        units: 'mm',
        createdAt: '',
        updatedAt: '',
        camera: { position: { x: 0, y: 0, z: 0 }, target: { x: 0, y: 0, z: 0 } },
        project: defaultProject(scene, 'checks'),
        scene,
      }),
    )
    expect(parsed).not.toBeNull()
    expect(reportOf(parsed!.scene)).toEqual(before)
    const p = boardOf(scene)
    p.edgeBanding = { x0: 'Unknown' }
    scene.parts = Array.from({ length: 205 }, (_, i) => ({
      ...structuredClone(p),
      id: `part-${i}`,
      label: `Part ${i}`,
    }))
    const report = reportOf(scene)
    expect(report.checkedParts).toBe(205)
    expect(report.findings.length).toBeGreaterThan(200)
    expect(report.findings.at(-1)?.reference).toBe(`M${report.findings.length}`)
  })

  it('reports an overlapping box pair with its operation provenance', () => {
    const scene = sceneOf()
    const board = boardOf(scene)
    board.cuts = [
      {
        kind: 'box',
        id: 'shelf',
        label: 'Shelf dado',
        face: '+Z',
        position: { x: 100, y: 100, z: 12 },
        size: { x: 60, y: 200, z: 6 },
        sourceJointId: 'joint-shelf',
      },
      {
        kind: 'box',
        id: 'bottom',
        label: 'Bottom dado',
        face: '+Z',
        position: { x: 130, y: 100, z: 12 },
        size: { x: 60, y: 200, z: 6 },
        sourceComponentId: 'component-bottom',
      },
    ]
    const report = reportOf(scene)
    expect(report.findings).toHaveLength(1)
    expect(report.findings[0]).toMatchObject({
      code: 'cut-intersection-review',
      message:
        'Cut "Shelf dado" [shelf]: shares removed material with cut "Bottom dado" [bottom]; verify this is intended.',
      operation: {
        id: 'shelf',
        label: 'Shelf dado',
        kind: 'box',
        sourceComponentId: null,
        sourceJointId: 'joint-shelf',
      },
      targets: [{ id: board.id, label: board.label, cabinetId: null, parentId: null }],
    })
  })

  it('reports invalid box geometry with the cut operation and drops the unassessed gap', () => {
    const scene = sceneOf()
    const board = boardOf(scene)
    board.cuts = [
      {
        kind: 'box',
        id: 'broken',
        label: 'Broken pocket',
        face: '+Z',
        position: { x: NaN, y: 100, z: 12 },
        size: { x: 60, y: 200, z: 6 },
        sourceJointId: 'joint-broken',
      },
    ]
    const report = reportOf(scene)
    expect(report.findings).toHaveLength(1)
    expect(report.findings[0]).toMatchObject({
      reference: 'M1',
      code: 'cut-geometry-review',
      message:
        'Cut "Broken pocket" [broken]: has a non-finite position or size, so its removed volume is undefined; correct the geometry before machining.',
      operation: {
        id: 'broken',
        label: 'Broken pocket',
        kind: 'box',
        sourceComponentId: null,
        sourceJointId: 'joint-broken',
      },
      targets: [{ id: board.id, label: board.label, cabinetId: null, parentId: null }],
    })
    expect(report.unassessed).not.toContain('Non-finite box cut geometry')
  })

  it('reports a thin web with the cut operation, the board target and the narrowed unassessed list', () => {
    const scene = sceneOf()
    const board = boardOf(scene)
    board.cuts = [
      {
        kind: 'box',
        id: 'shelf',
        label: 'Shelf dado',
        face: '+Z',
        position: { x: 100, y: 100, z: 12 },
        size: { x: 60, y: 200, z: 6 },
        sourceJointId: 'joint-shelf',
      },
      {
        kind: 'box',
        id: 'bottom',
        label: 'Bottom dado',
        face: '+Z',
        position: { x: 162, y: 100, z: 12 },
        size: { x: 60, y: 200, z: 6 },
      },
    ]
    const report = reportOf(scene)
    expect(report.findings).toHaveLength(1)
    expect(report.findings[0]).toMatchObject({
      reference: 'M1',
      code: 'cut-web-review',
      message:
        'Cut "Shelf dado" [shelf]: leaves a web of 2.00 mm with cut "Bottom dado" [bottom], thinner than the 3.00 mm minimum; verify this is intended.',
      operation: {
        id: 'shelf',
        label: 'Shelf dado',
        kind: 'box',
        sourceComponentId: null,
        sourceJointId: 'joint-shelf',
      },
      targets: [{ id: board.id, label: board.label, cabinetId: null, parentId: null }],
    })
    expect(report.unassessed).not.toContain('Minimum remaining material on round stock')
    expect(report.unassessed).not.toContain('Minimum remaining material between cuts')
    expect(report.unassessed).toHaveLength(6)
  })

  it('appends cut findings after drilling findings for the same part', () => {
    const scene = sceneOf()
    const board = boardOf(scene)
    board.cuts = [
      {
        kind: 'box',
        id: 'shelf',
        label: 'Shelf dado',
        face: '+Z',
        position: { x: 230, y: 330, z: 12 },
        size: { x: 60, y: 100, z: 6 },
      },
      {
        kind: 'box',
        id: 'bottom',
        label: 'Bottom dado',
        face: '+Z',
        position: { x: 230, y: 400, z: 12 },
        size: { x: 60, y: 100, z: 6 },
      },
      {
        kind: 'hole-array',
        id: 'pins',
        label: 'Shelf pins',
        face: '+Z',
        axis: 'U',
        start: { x: 200, y: 380, z: 18 },
        pitch: 32,
        count: 3,
        diameter: 5,
        depth: 12,
      },
    ]
    expect(reportOf(scene).findings.map((f) => f.code)).toEqual([
      'drilling-intersection',
      'cut-intersection-review',
    ])
  })

  it('keeps cut findings independent of visibility, placement and material rates', () => {
    const scene = sceneOf()
    const board = boardOf(scene)
    board.cuts = [
      {
        kind: 'box',
        id: 'a',
        label: 'A',
        face: '+Z',
        position: { x: 100, y: 100, z: 12 },
        size: { x: 60, y: 200, z: 6 },
      },
      {
        kind: 'box',
        id: 'b',
        label: 'B',
        face: '+Z',
        position: { x: 130, y: 100, z: 12 },
        size: { x: 60, y: 200, z: 6 },
      },
    ]
    const before = reportOf(scene)
    scene.parts.forEach((p) => {
      p.visible = false
      p.position.x += 1000
    })
    scene.materials['18mm Ply'].costPerM2 = 999
    expect(reportOf(scene)).toEqual(before)
  })

  it('reports no cut interference in the representative fixtures', () => {
    for (const scene of [manufacturingProject(), machiningProject()]) {
      const report = manufacturingChecks(
        manufacturingParts(scene.parts, scene.materials, scene.components),
      )
      // Thin webs are advisory findings, not interference: the machining fixture's round stock
      // deliberately leaves 0.5 mm between its axial bore and both the notch and the cross bore.
      expect(
        report.findings.filter(
          (f) => f.code.startsWith('cut-') && f.code !== 'cut-web-review',
        ),
      ).toEqual([])
    }
  })
})
