import { describe, expect, it, vi } from 'vitest'
import type { ZimmuFile } from './types'
import {
  validateCurrentFile,
  validateFileCarcaseParams,
  validateLegacyFileInput,
  ZimmuFileValidationError,
} from './fileValidation'
import { parseFile } from './useFile'
import { CARCASE_PRESETS, DEFAULT_FRAME } from './carcasePresets'
import { defaultSlopedTop } from './slopedTopRecipe'

const CAMERA = { position: { x: 250, y: -200, z: 150 }, target: { x: 0, y: 0, z: 0 } }

function file(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 17,
    name: 'Validated fixture',
    appVersion: '0.0.0',
    units: 'mm',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    camera: CAMERA,
    scene: { parts: [], materials: {}, hardware: [], joints: [], components: [] },
    ...overrides,
  }
}

function board(id = 'b1') {
  return {
    kind: 'board',
    id,
    label: 'Board',
    length: 600,
    width: 300,
    thickness: 18,
    grain: 'free',
    material: '',
    color: '#fff',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    rotationOrder: 'XYZ',
    cuts: [],
    visible: true,
    parentId: null,
    driven: false,
  }
}

describe('zimmu file validation boundary', () => {
  it('rejects a non-object root with a path-aware error', () => {
    expect(() => validateLegacyFileInput(null)).toThrowError(
      new ZimmuFileValidationError('file', 'must be an object'),
    )
  })

  it('rejects a non-numeric version before migration code sees it', () => {
    expect(() => validateLegacyFileInput(file({ version: '17' }))).toThrow(
      'file.version must be a finite number',
    )
  })

  it('rejects the wrong scene container type', () => {
    expect(() => validateLegacyFileInput(file({ scene: [] }))).toThrow(
      'file.scene must be an object',
    )
  })

  it('rejects parts that are not an array', () => {
    expect(() =>
      validateLegacyFileInput(
        file({ scene: { parts: {}, materials: {}, hardware: [], joints: [], components: [] } }),
      ),
    ).toThrow('file.scene.parts must be an array')
  })

  it('rejects a geometry number supplied as a string', () => {
    expect(() =>
      validateLegacyFileInput(
        file({
          scene: {
            parts: [{ ...board(), length: '600' }],
            materials: {},
            hardware: [],
            joints: [],
            components: [],
          },
        }),
      ),
    ).toThrow('file.scene.parts[0].length must be a finite number')
  })

  it('rejects a malformed vector before it can reach geometry code', () => {
    expect(() =>
      validateLegacyFileInput(
        file({
          scene: {
            parts: [{ ...board(), position: null }],
            materials: {},
            hardware: [],
            joints: [],
            components: [],
          },
        }),
      ),
    ).toThrow('file.scene.parts[0].position must be an object')
  })

  it('validates material numeric fields', () => {
    expect(() =>
      validateLegacyFileInput(
        file({
          scene: {
            parts: [],
            materials: { Ply: { thickness: '18' } },
            hardware: [],
            joints: [],
            components: [],
          },
        }),
      ),
    ).toThrow('file.scene.materials."Ply".thickness must be a finite number')
  })

  it('keeps the existing forward-compatible rule that unknown part kinds are skipped', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const raw = validateLegacyFileInput(
      file({
        scene: {
          parts: [{ kind: 'future-solid', id: 'future', label: 'Future' }],
          materials: {},
          hardware: [],
          joints: [],
          components: [],
        },
      }),
    )
    expect(raw.scene.parts).toEqual([])
    expect(warn).toHaveBeenCalledWith('zimmu: unknown part kind "future-solid" — skipped')
    warn.mockRestore()
  })

  it('parseFile returns a fully current-normalised board', () => {
    const parsed = parseFile(
      JSON.stringify(
        file({
          scene: {
            parts: [{ ...board(), grain: undefined, visible: undefined, driven: undefined }],
            materials: {},
            hardware: [],
            joints: [],
            components: [],
          },
        }),
      ),
    )
    expect(parsed.scene.parts[0]).toMatchObject({
      kind: 'board',
      grain: 'free',
      visible: true,
      driven: false,
      parentId: null,
    })
  })

  it('round-trips the optional independent pair-stile frame setting', () => {
    const params = {
      ...CARCASE_PRESETS[0].params,
      frame: { ...DEFAULT_FRAME, pairStile: true },
    }
    const component = {
      kind: 'carcase',
      id: 'cmp_pair',
      label: 'Pair frame',
      parentId: null,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      rotationOrder: 'XYZ',
      visible: true,
      params,
    }
    const parsed = parseFile(
      JSON.stringify(
        file({
          version: 20,
          scene: {
            parts: [],
            materials: {},
            hardware: [],
            joints: [],
            components: [component],
          },
        }),
      ),
    )
    const loaded = parsed.scene.components.find((c) => c.kind === 'carcase')
    expect(loaded?.kind).toBe('carcase')
    if (loaded?.kind !== 'carcase') return
    expect(loaded.params.frame?.pairStile).toBe(true)
  })

  it('round-trips independent frame zones and drawer physical-opening identity', () => {
    const base = CARCASE_PRESETS[0].params
    const zoneId = 'fo_drawer'
    const params = {
      ...base,
      frame: {
        ...DEFAULT_FRAME,
        layout: {
          [base.section.id]: {
            id: 'fo_root',
            size: { kind: 'equal' },
            content: {
              kind: 'split',
              axis: 'horizontal',
              children: [
                { id: 'fo_low', size: { kind: 'equal' }, content: { kind: 'leaf' } },
                {
                  id: zoneId,
                  size: { kind: 'fixed', mm: 140 },
                  front: { kind: 'drawer-front' },
                  content: { kind: 'leaf' },
                },
              ],
            },
          },
        },
      },
    }
    const carcase = {
      kind: 'carcase',
      id: 'cmp_frame_zones',
      label: 'Frame zones',
      parentId: null,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      rotationOrder: 'XYZ',
      visible: true,
      params,
    }
    const drawer = {
      kind: 'drawer',
      id: 'cmp_drawer_zone',
      label: 'Drawer',
      parentId: 'cmp_frame_zones',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      rotationOrder: 'XYZ',
      visible: true,
      sectionId: base.section.id,
      frameOpeningId: zoneId,
      params: {
        family: 'side-mount',
        material: '',
        runnerOffset: 32,
        boxHeight: null,
      },
      driven: true,
    }
    const parsed = parseFile(
      JSON.stringify(
        file({
          version: 20,
          scene: {
            parts: [],
            materials: {},
            hardware: [],
            joints: [],
            components: [carcase, drawer],
          },
        }),
      ),
    )
    const loaded = parsed.scene.components.find((component) => component.kind === 'carcase')
    expect(loaded?.kind).toBe('carcase')
    if (loaded?.kind !== 'carcase') return
    expect(loaded.params.frame?.layout?.[base.section.id]?.content.kind).toBe('split')
    const loadedDrawer = parsed.scene.components.find((component) => component.kind === 'drawer')
    expect(loadedDrawer?.kind).toBe('drawer')
    if (loadedDrawer?.kind !== 'drawer') return
    expect(loadedDrawer.frameOpeningId).toBe(zoneId)
  })

  it('round-trips a manual machining operation without turning it into a cut', () => {
    const operation = {
      kind: 'manual-machining',
      id: 'frame_manual_front-a-0',
      label: 'Blum inset adapter 1',
      hardwareKey: 'hinge-blum-clip-inset-175h5030-21',
      face: '-Z',
      at: { x: 100, y: 34, z: 0 },
      diameter: 3,
      pitch: 32,
      count: 2,
      angle: 12,
      edgeOffset: 10,
      template: 'Blum PLATEMATE',
      instruction: 'Fit with the documented angled template.',
      sourceComponentId: 'cmp_frame',
    }
    const parsed = parseFile(
      JSON.stringify(
        file({
          scene: {
            parts: [{ ...board(), operations: [operation] }],
            materials: {},
            hardware: [],
            joints: [],
            components: [],
          },
        }),
      ),
    )
    expect(parsed.scene.parts[0].kind).toBe('board')
    if (parsed.scene.parts[0].kind !== 'board') return
    expect(parsed.scene.parts[0].cuts).toEqual([])
    expect(parsed.scene.parts[0].operations).toEqual([operation])
  })

  it('rejects malformed manual machining geometry at the file boundary', () => {
    expect(() =>
      parseFile(
        JSON.stringify(
          file({
            scene: {
              parts: [
                {
                  ...board(),
                  operations: [
                    {
                      kind: 'manual-machining',
                      id: 'bad',
                      label: 'Bad',
                      hardwareKey: 'hinge',
                      face: '-Z',
                      at: { x: 0, y: 0, z: 0 },
                      diameter: 3,
                      pitch: 32,
                      count: 2,
                      angle: '12',
                      edgeOffset: 10,
                      template: 'template',
                      instruction: 'instruction',
                    },
                  ],
                },
              ],
              materials: {},
              hardware: [],
              joints: [],
              components: [],
            },
          }),
        ),
      ),
    ).toThrow(/operations\[0\]\.angle/)
  })

  it('the final current-model assertion rejects duplicate part ids', () => {
    const current = file({
      scene: {
        parts: [board('dup'), board('dup')],
        materials: {},
        hardware: [],
        joints: [],
        components: [],
      },
    }) as unknown as ZimmuFile
    expect(() => validateCurrentFile(current)).toThrow('file.scene.parts[1].id duplicates id "dup"')
  })

  it('accepts a valid current file end to end', () => {
    const parsed = parseFile(
      JSON.stringify(
        file({
          scene: {
            parts: [board()],
            materials: { Ply: { thickness: 18, sheet: { length: 2440, width: 1220 } } },
            hardware: [],
            joints: [],
            components: [],
          },
        }),
      ),
    )
    expect(parsed.name).toBe('Validated fixture')
    expect(parsed.scene.parts).toHaveLength(1)
  })
})

describe('carcase parameter contract', () => {
  const fullParams = () => ({
    ...CARCASE_PRESETS[0].params,
    frame: DEFAULT_FRAME,
    edgeMaterial: 'Edge 1mm',
    slopedTop: defaultSlopedTop(),
  })

  it('accepts a complete parameter bag and preserves unknown future keys', () => {
    const validated = validateFileCarcaseParams({ ...fullParams(), futureField: 7 }, 'params')
    expect((validated as unknown as Record<string, unknown>).futureField).toBe(7)
    expect(Object.keys(validated).sort()).toEqual(
      [...Object.keys(fullParams()), 'futureField'].sort(),
    )
  })

  it('does not invent absent optional fields', () => {
    const validated = validateFileCarcaseParams(CARCASE_PRESETS[0].params, 'params')
    expect(Object.keys(validated)).not.toContain('slopedTop')
    expect(Object.keys(validated)).not.toContain('frame')
    expect(Object.keys(validated)).not.toContain('edgeMaterial')
  })

  it.each([
    ['width', undefined],
    ['height', '720'],
    ['depth', 0],
    ['carcaseMaterial', ''],
    ['backMaterial', 3],
    ['frontMaterial', null],
    ['frameMaterial', '   '],
    ['hasTop', 'yes'],
    ['backMode', 'wrong'],
    ['baseMode', 'wrong'],
    ['frontMount', 'wrong'],
    ['jointMethod', 'wrong'],
    ['toeKickHeight', -1],
    ['frontReveal', '3'],
    ['section', {}],
    ['edgeMaterial', 12],
    ['slopedTop', {}],
    ['frame', { stileWidth: 'wide' }],
  ])('rejects an invalid %s with its own path', (key, value) => {
    expect(() =>
      validateFileCarcaseParams({ ...fullParams(), [key]: value }, 'params'),
    ).toThrowError(`params.${key}`)
  })
})

describe('anchor validation', () => {
  const carcase = (id: string, anchor?: unknown) => ({
    kind: 'carcase',
    id,
    label: id,
    parentId: null,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    rotationOrder: 'XYZ',
    visible: true,
    params: CARCASE_PRESETS[0].params,
    ...(anchor === undefined ? {} : { anchor }),
  })

  const withComponents = (components: unknown[]) =>
    file({
      scene: { parts: [], materials: {}, hardware: [], joints: [], components },
    }) as unknown as ZimmuFile

  // An anchor's target is the same kind of reference parentId is, over a different graph. A
  // dangling one is detached at resolve time, but a file naming a component it does not carry is
  // malformed rather than merely stale.
  it('rejects an anchor naming a component that is not in the file', () => {
    expect(() =>
      validateCurrentFile(
        withComponents([
          carcase('cmp_a', { to: 'cmp_ghost', face: 'right', gap: 0, offset: { u: 0, v: 0 } }),
        ]),
      ),
    ).toThrow(/anchor\.to/)
  })

  it('accepts an anchor naming a live component', () => {
    expect(() =>
      validateCurrentFile(
        withComponents([
          carcase('cmp_a'),
          carcase('cmp_b', { to: 'cmp_a', face: 'left', gap: 0, offset: { u: 0, v: 0 } }),
        ]),
      ),
    ).not.toThrow()
  })

  it('accepts a component with no anchor at all', () => {
    expect(() => validateCurrentFile(withComponents([carcase('cmp_a')]))).not.toThrow()
  })
})
