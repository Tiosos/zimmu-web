import { slopeFixture } from './__fixtures__/slope'
import { previewSlope, defaultSlopeDraft } from './slopedTop'
import { stockFixture, stockOption } from '../nest/__fixtures__/stock'
import { previewStockPlan } from './stockPlanning'
import { grainFixture } from './__fixtures__/grainMatch'
import { previewGrainMatch } from './grainMatching'
import { defaultProject } from './projectStructure'
import { motionScene as openingMotionScene } from './__fixtures__/motion'
import { openingTargets, defaultOpeningSetting, previewOpeningSettings } from './openingMotion'
import { defaultOpeningMotion } from './openingMotionRecipe'
import { installationFixture } from './__fixtures__/installation'
import {
  installationDraft,
  previewInstallation,
  wallFillerDraft,
  previewWallFiller,
} from './roomInstallation'
import { cornerScene } from './__fixtures__/corners'
import { cornerDraft, previewCorner } from './cornerPanels'
import { defaultApplianceBay } from './applianceRecipe'
import { applianceOpenings, previewAppliance } from './applianceBays'
import { defaultServiceFeature } from './serviceRecipe'
import { previewService, serviceCutId } from './serviceMachining'
import { previewMaterials, stageMaterials, stageEdges } from './cabinetMaterials'
import { previewRunWorktop as previewRunPanel, runPanelDraft } from './runWorktops'
import { interiorTargets, previewInteriors } from './shelvesInteriors'
import { defaultInterior as interiorDefaults } from './sectionInterior'
import { previewRunFit, runFitDraft } from './runFit'
import { previewMotion, stageHinges, emptyMotionDraft, motionDoors } from './motionHardware'
import { defaultHingeLayout } from './hingeLayout'
import { previewWorktopMachining } from './worktopMachining'
import { defaultWorktopFeature } from './worktopMachiningRecipe'
import { previewRunWorktop, runWorktopDraft } from './runWorktops'
import { pullTargets, previewPulls, stagePull } from './pullLayout'
import { defaultPull } from './pullPattern'
import {
  frontTargets,
  emptyFrontsDraft,
  stageFront,
  stageDrawer,
  previewFronts,
} from './frontsDrawers'
import { finishingDraft, previewFinishing } from './finishingPanels'
import { layoutDraft, stageLayout, previewLayout } from './layoutTools'
import { placementDraft, previewPlacement } from './placementTools'
import { openingLayout } from './openingLayouts'
import { packageFixture } from './__fixtures__/companyCatalogue'
import { installedDefinitions } from './catalogue'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import type {
  BoardPart,
  BoxCut,
  Anchor,
  CarcaseComponent,
  CarcaseParams,
  CutDef,
  CylinderPart,
  DadoJoint,
  FingerJoint,
  TongueGrooveJoint,
  HalfLapJoint,
  MortiseTenonJoint,
  ComponentId,
  FaceHit,
  Part,
  PartId,
  Scene,
  ZimmuFile,
} from './types'

function asBoard(p: Part): BoardPart {
  if (p.kind !== 'board') throw new Error('expected board part')
  return p
}

const mockBuildPart = vi.fn()
const mockExportStep = vi.fn()

vi.mock('comlink', () => ({
  wrap: () => ({ buildPart: mockBuildPart, buildBox: vi.fn(), exportStep: mockExportStep }),
  expose: vi.fn(),
  transfer: vi.fn((data: unknown) => data),
}))

vi.stubGlobal(
  'Worker',
  vi.fn(function MockWorker(this: { terminate: () => void }) {
    this.terminate = vi.fn()
  }),
)

import { useScene, buildSpecForPart, applyPipeline } from './useScene'
import { PART_COLORS } from './palette'
import { regenerateFaceFrames } from './regenerateFaceFrames'
import { resolveWorldMatrix } from '../geom/transform'
import { componentsById } from './componentTree'
import { CARCASE_PRESETS, DEFAULT_FRAME_MATERIAL, PRESET_MATERIALS } from './carcasePresets'
import { freshSectionIds } from './sectionTree'
import { carcaseRoles } from './carcaseRoles'
import { setFrontOn } from './sectionInterior'
import { roleThicknessFor } from './resolveThickness'
import { jointKindFor } from './resolveJointKind'
import { jointInvolves } from './jointInvolves'
import { changeJointKind } from './changeJointKind'
import { FILE_FORMAT_VERSION, parseFile } from './useFile'

import { previewProjectRules } from './ruleFlow'
import { DEFAULT_CABINET_RULES } from './constructionRules'

function renderSeeded() {
  const hook = renderHook(() => useScene())
  act(() => {
    hook.result.current.replaceScene({
      ...hook.result.current.scene,
      parts: [
        {
          kind: 'board',
          id: 'board_seed',
          label: 'Board 1',
          length: 200,
          width: 100,
          thickness: 25,
          grain: 'free',
          material: '',
          color: PART_COLORS[0],
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          rotationOrder: 'XYZ',
          cuts: [],
          visible: true,
          parentId: null,
          driven: false,
        },
      ],
    })
  })
  return hook
}

describe('useScene', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBuildPart.mockResolvedValue({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    })
  })

  it('accepts project rules in one undo step and uses them for new cabinets', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const original = result.current.scene
    const preview = previewProjectRules(original, {
      ...DEFAULT_CABINET_RULES,
      project: { frontReveal: 5 },
    })
    expect(preview.errors).toEqual([])
    act(() => {
      expect(result.current.onApplyRulePreview(preview)).toBe(true)
    })
    expect(result.current.undoLabel).toBe('Apply cabinet rules')
    expect(
      (result.current.scene.components.find((c) => c.kind === 'carcase') as CarcaseComponent).params
        .frontReveal,
    ).toBe(5)
    act(() => result.current.undo())
    expect(result.current.scene).toEqual(original)
    act(() => result.current.redo())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[1]))
    const cabinets = result.current.scene.components.filter(
      (c): c is CarcaseComponent => c.kind === 'carcase',
    )
    expect(cabinets.map((c) => c.params.frontReveal)).toEqual([5, 5])
    expect(cabinets.map((c) => c.catalogue?.overrides)).toEqual([{}, {}])
    act(() => {
      expect(result.current.onApplyRulePreview(preview)).toBe(false)
    })
  })

  it('pins a placed catalogue cabinet and tracks edits through undo and redo', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const placed = result.current.scene.components.find(
      (c): c is CarcaseComponent => c.kind === 'carcase',
    )!
    expect(placed.catalogue).toEqual({ id: 'starter.base-600', version: 1, overrides: {} })
    const originalPartCount = result.current.scene.parts.length
    act(() =>
      result.current.onUpdateComponent(placed.id, (c) =>
        c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 750 } } : c,
      ),
    )
    const edited = result.current.scene.components.find(
      (c): c is CarcaseComponent => c.kind === 'carcase',
    )!
    expect(edited.catalogue?.overrides).toEqual({ width: 750 })
    expect(edited.params.width).toBe(750)
    expect(result.current.scene.parts.length).toBe(originalPartCount)
    act(() => result.current.undo())
    expect(
      (result.current.scene.components.find((c) => c.id === placed.id) as CarcaseComponent)
        .catalogue?.overrides,
    ).toEqual({})
    act(() => result.current.redo())
    expect(
      (result.current.scene.components.find((c) => c.id === placed.id) as CarcaseComponent)
        .catalogue?.overrides,
    ).toEqual({ width: 750 })
  })

  it('does not add a scene undo entry for derived wall positioning', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    expect(result.current.canUndo).toBe(true)
    const id = result.current.scene.components.find((c) => c.kind === 'carcase')!.id
    act(() =>
      result.current.syncComponents((components) =>
        components.map((c) => (c.id === id ? { ...c, position: { ...c.position, x: 1000 } } : c)),
      ),
    )
    expect(result.current.scene.components.find((c) => c.id === id)?.position.x).toBe(1000)
    act(() => result.current.undo())
    expect(result.current.scene.components.find((c) => c.id === id)).toBeUndefined()
  })

  it('starts with an empty scene, like File > New, but with the preset materials', () => {
    const { result } = renderHook(() => useScene())
    expect(result.current.scene.parts).toEqual([])
    expect(Object.keys(result.current.scene.materials).length).toBeGreaterThan(0)
    expect(result.current.nextLabel).toBe('Board 1')
  })

  it('becomes ready on an empty scene by warming the kernel, so the first board can be added', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    expect(result.current.scene.parts).toEqual([])
    expect(result.current.geometries.size).toBe(0)
  })

  it('starts with occtReady false', () => {
    const { result } = renderHook(() => useScene())
    expect(result.current.occtReady).toBe(false)
  })

  it('sets occtReady true after first buildPart resolves', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
  })

  it('onAdd is a no-op when occtReady is false', () => {
    const { result } = renderSeeded()
    act(() => {
      result.current.onAdd('board')
    })
    expect(result.current.scene.parts).toHaveLength(1)
  })

  it('onAdd appends a new board when occtReady is true', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    act(() => {
      result.current.onAdd('board')
    })
    expect(result.current.scene.parts).toHaveLength(2)
    expect(result.current.scene.parts[1].label).toBe('Board 2')
  })

  it('onAdd auto-selects the new part', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    act(() => {
      result.current.onAdd('board')
    })
    const newId = result.current.scene.parts[1].id
    expect(result.current.selectedId).toBe(newId)
  })

  it('onRemove removes the part and clears selectedId when matched', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    act(() => {
      result.current.onAdd('board')
    })
    const id = result.current.scene.parts[1].id
    act(() => {
      result.current.onRemove(id)
    })
    expect(result.current.scene.parts).toHaveLength(1)
    expect(result.current.selectedId).toBeNull()
  })

  it('onUpdate replaces the matching part', () => {
    const { result } = renderSeeded()
    const original = result.current.scene.parts[0]
    act(() => {
      result.current.onUpdate(original.id, (p) => ({ ...p, label: 'Updated' }))
    })
    expect(result.current.scene.parts[0].label).toBe('Updated')
  })

  it('onDuplicate appends a clone after the original', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const id = result.current.scene.parts[0].id
    act(() => {
      result.current.onDuplicate(id)
    })
    expect(result.current.scene.parts).toHaveLength(2)
    expect(result.current.scene.parts[1].id).not.toBe(id)
  })

  it('onDuplicate resets rotation to zero', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const original = result.current.scene.parts[0]
    act(() => {
      result.current.onUpdate(original.id, (p) => ({ ...p, rotation: { x: 45, y: 0, z: 0 } }))
    })
    act(() => {
      result.current.onDuplicate(original.id)
    })
    expect(result.current.scene.parts[1].rotation).toEqual({ x: 0, y: 0, z: 0 })
  })

  it('onDuplicate selects the clone', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const origId = result.current.scene.parts[0].id
    act(() => {
      result.current.onDuplicate(origId)
    })
    const cloneId = result.current.scene.parts[1].id
    expect(result.current.selectedId).toBe(cloneId)
  })

  it('undo after onDuplicate restores selection to original', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const origId = result.current.scene.parts[0].id
    act(() => {
      result.current.onDuplicate(origId)
    })
    act(() => {
      result.current.undo()
    })
    expect(result.current.selectedId).toBe(origId)
  })

  it('onToggleVisible hides a visible part', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const id = result.current.scene.parts[0].id
    act(() => {
      result.current.onToggleVisible(id)
    })
    expect(result.current.scene.parts[0].visible).toBe(false)
  })

  it('onToggleVisible twice restores visibility', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const id = result.current.scene.parts[0].id
    act(() => {
      result.current.onToggleVisible(id)
    })
    act(() => {
      result.current.onToggleVisible(id)
    })
    expect(result.current.scene.parts[0].visible).toBe(true)
  })

  it('undo after onToggleVisible restores original visibility', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const id = result.current.scene.parts[0].id
    act(() => {
      result.current.onToggleVisible(id)
    })
    expect(result.current.scene.parts[0].visible).toBe(false)
    act(() => {
      result.current.undo()
    })
    expect(result.current.scene.parts[0].visible).toBe(true)
  })

  it('redo after onToggleVisible re-hides the part', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const id = result.current.scene.parts[0].id
    act(() => {
      result.current.onToggleVisible(id)
    })
    act(() => {
      result.current.undo()
    })
    expect(result.current.scene.parts[0].visible).toBe(true)
    act(() => {
      result.current.redo()
    })
    expect(result.current.scene.parts[0].visible).toBe(false)
  })

  it('onToggleVisible with unknown id is a no-op', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const before = result.current.scene.parts[0].visible
    act(() => {
      result.current.onToggleVisible('nonexistent_id' as PartId)
    })
    expect(result.current.scene.parts[0].visible).toBe(before)
  })

  it('nextLabel increments with each add', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    expect(result.current.nextLabel).toBe('Board 2')
    act(() => {
      result.current.onAdd('board')
    })
    expect(result.current.nextLabel).toBe('Board 3')
  })

  it('replaceScene replaces parts, clears selectedId, resets labelCounter', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    act(() => {
      result.current.onAdd('board')
    })
    act(() => {
      result.current.onSelect({ kind: 'part', id: result.current.scene.parts[1].id })
    })

    const replacement = {
      parts: [
        {
          kind: 'board' as const,
          id: 'board_test',
          label: 'Board 5',
          length: 300,
          width: 150,
          thickness: 30,
          grain: 'free' as const,
          material: '',
          color: '#d4a373',
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          rotationOrder: 'XYZ' as const,
          cuts: [],
          visible: true,
          parentId: null,
          driven: false,
        },
      ],
      materials: {},
      components: [],
      hardware: [],
      joints: [],
    }
    act(() => {
      result.current.replaceScene(replacement)
    })

    expect(result.current.scene.parts).toHaveLength(1)
    expect(result.current.scene.parts[0].id).toBe('board_test')
    expect(result.current.selectedId).toBeNull()
    expect(result.current.nextLabel).toBe('Board 6')
  })

  it('replaceScene with empty parts resets labelCounter to 1', () => {
    const { result } = renderHook(() => useScene())
    act(() => {
      result.current.replaceScene({
        parts: [],
        materials: {},
        hardware: [],
        joints: [],
        components: [],
      })
    })
    expect(result.current.scene.parts).toHaveLength(0)
    expect(result.current.nextLabel).toBe('Board 1')
  })

  describe('undo/redo', () => {
    it('starts with canUndo false, canRedo false, labels null', () => {
      const { result } = renderHook(() => useScene())
      expect(result.current.canUndo).toBe(false)
      expect(result.current.canRedo).toBe(false)
      expect(result.current.undoLabel).toBeNull()
      expect(result.current.redoLabel).toBeNull()
    })

    it('after onAdd: canUndo true, undoLabel "Add Board 2", canRedo false', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })
      expect(result.current.canUndo).toBe(true)
      expect(result.current.undoLabel).toBe('Add Board 2')
      expect(result.current.canRedo).toBe(false)
    })

    it('undo after onAdd removes the added part', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })
      expect(result.current.scene.parts).toHaveLength(2)
      act(() => {
        result.current.undo()
      })
      expect(result.current.scene.parts).toHaveLength(1)
    })

    it('undo after onAdd clears selectedId if it pointed to the removed part', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })
      const addedId = result.current.scene.parts[1].id
      expect(result.current.selectedId).toBe(addedId)
      act(() => {
        result.current.undo()
      })
      expect(result.current.selectedId).toBeNull()
    })

    it('redo after undo re-adds the part with the same id', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })
      const addedId = result.current.scene.parts[1].id
      act(() => {
        result.current.undo()
      })
      expect(result.current.scene.parts).toHaveLength(1)
      act(() => {
        result.current.redo()
      })
      expect(result.current.scene.parts).toHaveLength(2)
      expect(result.current.scene.parts[1].id).toBe(addedId)
    })

    it('after undo: canUndo false, canRedo true, redoLabel "Add Board 2"', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })
      act(() => {
        result.current.undo()
      })
      expect(result.current.canUndo).toBe(false)
      expect(result.current.canRedo).toBe(true)
      expect(result.current.redoLabel).toBe('Add Board 2')
    })

    it('after onRemove: canUndo true, undoLabel "Remove Board 1"', () => {
      const { result } = renderSeeded()
      const id = result.current.scene.parts[0].id
      act(() => {
        result.current.onRemove(id)
      })
      expect(result.current.canUndo).toBe(true)
      expect(result.current.undoLabel).toBe('Remove Board 1')
    })

    it('undo after onRemove reinserts part at its original index', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      }) // adds Board 2 at index 1
      const firstId = result.current.scene.parts[0].id
      act(() => {
        result.current.onRemove(firstId)
      }) // removes index-0 part
      act(() => {
        result.current.undo()
      })
      expect(result.current.scene.parts).toHaveLength(2)
      expect(result.current.scene.parts[0].id).toBe(firstId)
    })

    it('redo after remove-undo removes the part again', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      const id = result.current.scene.parts[0].id
      act(() => {
        result.current.onRemove(id)
      })
      act(() => {
        result.current.undo()
      })
      expect(result.current.scene.parts).toHaveLength(1)
      act(() => {
        result.current.redo()
      })
      expect(result.current.scene.parts).toHaveLength(0)
    })

    it('after onDuplicate: canUndo true, undoLabel "Duplicate Board 1"', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      const id = result.current.scene.parts[0].id
      act(() => {
        result.current.onDuplicate(id)
      })
      expect(result.current.canUndo).toBe(true)
      expect(result.current.undoLabel).toBe('Duplicate Board 1')
    })

    it('undo after onDuplicate removes the clone, leaves original', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      const origId = result.current.scene.parts[0].id
      act(() => {
        result.current.onDuplicate(origId)
      })
      act(() => {
        result.current.undo()
      })
      expect(result.current.scene.parts).toHaveLength(1)
      expect(result.current.scene.parts[0].id).toBe(origId)
    })

    it('redo after duplicate-undo reinserts clone at idx+1', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      const origId = result.current.scene.parts[0].id
      act(() => {
        result.current.onDuplicate(origId)
      })
      const cloneId = result.current.scene.parts[1].id
      act(() => {
        result.current.undo()
      })
      expect(result.current.scene.parts).toHaveLength(1)
      act(() => {
        result.current.redo()
      })
      expect(result.current.scene.parts).toHaveLength(2)
      expect(result.current.scene.parts[1].id).toBe(cloneId)
      expect(result.current.selectedId).toBe(cloneId)
    })

    it('after onUpdate: canUndo true, undoLabel "Update Board 1"', () => {
      const { result } = renderSeeded()
      const id = result.current.scene.parts[0].id
      act(() => {
        result.current.onUpdate(id, (p) => ({ ...p, length: 300 }))
      })
      expect(result.current.canUndo).toBe(true)
      expect(result.current.undoLabel).toBe('Update Board 1')
    })

    it('undo after onUpdate restores the previous length', () => {
      const { result } = renderSeeded()
      const id = result.current.scene.parts[0].id
      const originalLength = result.current.scene.parts[0].length
      act(() => {
        result.current.onUpdate(id, (p) => ({ ...p, length: 300 }))
      })
      act(() => {
        result.current.undo()
      })
      expect(result.current.scene.parts[0].length).toBe(originalLength)
    })

    it('redo after update-undo re-applies the update', () => {
      const { result } = renderSeeded()
      const id = result.current.scene.parts[0].id
      const originalLength = result.current.scene.parts[0].length
      act(() => {
        result.current.onUpdate(id, (p) => ({ ...p, length: 300 }))
      })
      act(() => {
        result.current.undo()
      })
      expect(result.current.scene.parts[0].length).toBe(originalLength)
      act(() => {
        result.current.redo()
      })
      expect(result.current.scene.parts[0].length).toBe(300)
    })

    it('two consecutive onUpdate on same part produce one undo step', () => {
      const { result } = renderSeeded()
      const id = result.current.scene.parts[0].id
      act(() => {
        result.current.onUpdate(id, (p) => ({ ...p, length: 300 }))
      })
      act(() => {
        result.current.onUpdate(id, (p) => ({ ...p, length: 400 }))
      })
      expect(result.current.canUndo).toBe(true)
      act(() => {
        result.current.undo()
      })
      expect(result.current.canUndo).toBe(false)
    })

    it('coalesced undo restores to value before the first edit', () => {
      const { result } = renderSeeded()
      const id = result.current.scene.parts[0].id
      const originalLength = result.current.scene.parts[0].length
      act(() => {
        result.current.onUpdate(id, (p) => ({ ...p, length: 300 }))
      })
      act(() => {
        result.current.onUpdate(id, (p) => ({ ...p, length: 400 }))
      })
      act(() => {
        result.current.undo()
      })
      expect(result.current.scene.parts[0].length).toBe(originalLength)
    })

    it('onUpdate on different parts creates two separate undo steps', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })
      const id0 = result.current.scene.parts[0].id
      const id1 = result.current.scene.parts[1].id
      act(() => {
        result.current.onUpdate(id0, (p) => ({ ...p, length: 300 }))
      })
      act(() => {
        result.current.onUpdate(id1, (p) => ({ ...p, length: 400 }))
      })
      act(() => {
        result.current.undo()
      }) // undoes id1 update
      expect(result.current.canUndo).toBe(true) // id0 update still in history
      expect(result.current.scene.parts[1].length).toBe(200) // id1 restored
      expect(result.current.scene.parts[0].length).toBe(300) // id0 still updated
    })

    it('history is capped at 50: 51st add is not undoable', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      for (let i = 0; i < 51; i++) {
        act(() => {
          result.current.onAdd('board')
        })
      }
      for (let i = 0; i < 50; i++) {
        act(() => {
          result.current.undo()
        })
      }
      expect(result.current.canUndo).toBe(false)
      // 2 parts remain: original Board 1 + first-added Board 2 (evicted from history)
      expect(result.current.scene.parts).toHaveLength(2)
    })

    it('replaceScene clears canUndo and canRedo', async () => {
      const { result } = renderHook(() => useScene())
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })
      expect(result.current.canUndo).toBe(true)
      act(() => {
        result.current.replaceScene({
          parts: [],
          materials: {},
          hardware: [],
          joints: [],
          components: [],
        })
      })
      expect(result.current.canUndo).toBe(false)
      expect(result.current.canRedo).toBe(false)
    })

    it('undo after replaceScene is a no-op and does not throw', async () => {
      const { result } = renderHook(() => useScene())
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })
      act(() => {
        result.current.replaceScene({
          parts: [],
          materials: {},
          hardware: [],
          joints: [],
          components: [],
        })
      })
      expect(() => {
        act(() => {
          result.current.undo()
        })
      }).not.toThrow()
      expect(result.current.scene.parts).toHaveLength(0)
    })

    it('onUpdate with historyLabel suppresses coalescing — two undos required', () => {
      const { result } = renderSeeded()
      const id = result.current.scene.parts[0].id
      const pos0 = result.current.scene.parts[0].position.z

      act(() => {
        result.current.onUpdate(
          id,
          (p) => ({ ...p, position: { ...p.position, z: 50 } }),
          'Snap A to B',
        )
      })
      const pos1 = result.current.scene.parts[0].position.z // 50

      act(() => {
        result.current.onUpdate(
          id,
          (p) => ({ ...p, position: { ...p.position, z: 100 } }),
          'Snap A to B',
        )
      })

      // Without historyLabel these two would coalesce into one undo step.
      // With historyLabel each is a discrete entry.
      act(() => {
        result.current.undo()
      })
      expect(result.current.scene.parts[0].position.z).toBe(pos1) // intermediate

      act(() => {
        result.current.undo()
      })
      expect(result.current.scene.parts[0].position.z).toBe(pos0) // original (0)
    })

    it('after onAdd then undo, next onAdd creates Board 2 not Board 3', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })
      act(() => {
        result.current.undo()
      })
      expect(result.current.nextLabel).toBe('Board 2')
      act(() => {
        result.current.onAdd('board')
      })
      expect(result.current.scene.parts[1].label).toBe('Board 2')
    })
  })

  it('passes cuts array to buildPart when geometry is triggered', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    mockBuildPart.mockClear()

    const id = result.current.scene.parts[0].id
    act(() => {
      result.current.onUpdate(
        id,
        (p) =>
          ({
            ...p,
            cuts: [
              {
                id: 'cut_1',
                label: 'Cut 1',
                kind: 'box' as const,
                face: '+Z' as const,
                position: { x: 90, y: 40, z: 15 },
                size: { x: 20, y: 20, z: 10 },
              },
            ],
          }) as Part,
      )
    })

    await waitFor(() =>
      expect(mockBuildPart).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'board',
          cuts: [
            {
              id: 'cut_1',
              label: 'Cut 1',
              kind: 'box',
              face: '+Z',
              position: { x: 90, y: 40, z: 15 },
              size: { x: 20, y: 20, z: 10 },
            },
          ],
        }),
      ),
    )
  })

  describe('onUpdateCut', () => {
    const cut1: CutDef = {
      id: 'cut_1',
      label: 'Cut 1',
      kind: 'box',
      face: '+Z',
      position: { x: 90, y: 40, z: 15 },
      size: { x: 20, y: 20, z: 10 },
    }

    it('updates the matching cut', () => {
      const { result } = renderSeeded()
      const partId = result.current.scene.parts[0].id
      act(() => {
        result.current.onUpdate(partId, (p) => ({ ...p, cuts: [cut1] }) as Part)
      })
      act(() => {
        result.current.onUpdateCut(partId, 'cut_1', (c) => ({
          ...(c as BoxCut),
          size: { ...(c as BoxCut).size, x: 30 },
        }))
      })
      expect((asBoard(result.current.scene.parts[0]).cuts[0] as BoxCut).size.x).toBe(30)
    })

    it('creates an undoable entry (single undo restores)', () => {
      const { result } = renderSeeded()
      const partId = result.current.scene.parts[0].id
      act(() => {
        result.current.onUpdate(partId, (p) => ({ ...p, cuts: [cut1] }) as Part)
      })
      act(() => {
        result.current.onUpdateCut(partId, 'cut_1', (c) => ({
          ...(c as BoxCut),
          size: { ...(c as BoxCut).size, x: 30 },
        }))
      })
      act(() => {
        result.current.undo()
      })
      expect((asBoard(result.current.scene.parts[0]).cuts[0] as BoxCut).size.x).toBe(20)
    })

    it('propagates u/v sizes to paired cut; single undo restores both', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })

      const partAId = result.current.scene.parts[0].id
      const partBId = result.current.scene.parts[1].id

      const cutA: CutDef = {
        id: 'cut_a',
        label: 'Mortise',
        kind: 'box',
        face: '+Z',
        position: { x: 90, y: 40, z: 15 },
        size: { x: 30, y: 50, z: 10 },
        pairedCutId: `${partBId}:cut_b`,
      }
      const cutB: CutDef = {
        id: 'cut_b',
        label: 'Tenon',
        kind: 'box',
        face: '+Z',
        position: { x: 0, y: 0, z: 15 },
        size: { x: 30, y: 50, z: 10 },
        pairedCutId: `${partAId}:cut_a`,
      }

      act(() => {
        result.current.onUpdate(partAId, (p) => ({ ...p, cuts: [cutA] }) as Part)
        result.current.onUpdate(partBId, (p) => ({ ...p, cuts: [cutB] }) as Part)
      })

      // Update cut A's u-axis size (x for +Z face: axes.u='x')
      act(() => {
        result.current.onUpdateCut(partAId, 'cut_a', (c) => ({
          ...(c as BoxCut),
          size: { ...(c as BoxCut).size, x: 40 },
        }))
      })

      // cut A updated
      expect((asBoard(result.current.scene.parts[0]).cuts[0] as BoxCut).size.x).toBe(40)
      // cut B's u-axis (also x, both are +Z face) updated by propagation
      expect((asBoard(result.current.scene.parts[1]).cuts[0] as BoxCut).size.x).toBe(40)

      // single undo restores both
      act(() => {
        result.current.undo()
      })
      expect((asBoard(result.current.scene.parts[0]).cuts[0] as BoxCut).size.x).toBe(30)
      expect((asBoard(result.current.scene.parts[1]).cuts[0] as BoxCut).size.x).toBe(30)
    })
  })

  describe('onAddMitre', () => {
    it('adds a mitre cut with defaults and undo removes it', () => {
      const { result } = renderSeeded()
      const partId = result.current.scene.parts[0].id
      act(() => {
        result.current.onAddMitre(partId)
      })
      expect(asBoard(result.current.scene.parts[0]).cuts).toHaveLength(1)
      const mitre = asBoard(result.current.scene.parts[0]).cuts[0]
      expect(mitre.kind).toBe('mitre')
      if (mitre.kind !== 'mitre') throw new Error('expected mitre')
      expect(mitre).toMatchObject({ end: '+X', axis: 'Z', angle: 45 })
      act(() => {
        result.current.undo()
      })
      expect(asBoard(result.current.scene.parts[0]).cuts).toHaveLength(0)
    })

    it('editing the mitre angle via onUpdateCut updates it', () => {
      const { result } = renderSeeded()
      const partId = result.current.scene.parts[0].id
      act(() => {
        result.current.onAddMitre(partId)
      })
      const mitreId = asBoard(result.current.scene.parts[0]).cuts[0].id
      act(() => {
        result.current.onUpdateCut(partId, mitreId, (c) =>
          c.kind !== 'mitre' ? c : { ...c, angle: 30 },
        )
      })
      const updated = asBoard(result.current.scene.parts[0]).cuts[0]
      if (updated.kind !== 'mitre') throw new Error('expected mitre')
      expect(updated.angle).toBe(30)
    })
  })

  describe('onRemoveCut', () => {
    it('removes cut from the part', () => {
      const { result } = renderSeeded()
      const partId = result.current.scene.parts[0].id
      act(() => {
        result.current.onUpdate(
          partId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_1',
                  label: 'Cut 1',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 0 },
                  size: { x: 20, y: 20, z: 10 },
                },
              ],
            }) as Part,
        )
      })
      act(() => {
        result.current.onRemoveCut(partId, 'cut_1')
      })
      expect(asBoard(result.current.scene.parts[0]).cuts).toHaveLength(0)
    })

    it('clears stale pairedCutId references on other parts', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })

      const partAId = result.current.scene.parts[0].id
      const partBId = result.current.scene.parts[1].id

      act(() => {
        result.current.onUpdate(
          partAId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_a',
                  label: 'A',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 15 },
                  size: { x: 20, y: 20, z: 10 },
                },
              ],
            }) as Part,
        )
        result.current.onUpdate(
          partBId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_b',
                  label: 'B',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 15 },
                  size: { x: 20, y: 20, z: 10 },
                  pairedCutId: `${partAId}:cut_a`,
                },
              ],
            }) as Part,
        )
      })

      act(() => {
        result.current.onRemoveCut(partAId, 'cut_a')
      })

      expect(asBoard(result.current.scene.parts[0]).cuts).toHaveLength(0)
      expect((asBoard(result.current.scene.parts[1]).cuts[0] as BoxCut).pairedCutId).toBeUndefined()
    })

    it('undo restores cut and paired references in one step', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })

      const partAId = result.current.scene.parts[0].id
      const partBId = result.current.scene.parts[1].id

      act(() => {
        result.current.onUpdate(
          partAId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_a',
                  label: 'A',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 15 },
                  size: { x: 20, y: 20, z: 10 },
                },
              ],
            }) as Part,
        )
        result.current.onUpdate(
          partBId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_b',
                  label: 'B',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 15 },
                  size: { x: 20, y: 20, z: 10 },
                  pairedCutId: `${partAId}:cut_a`,
                },
              ],
            }) as Part,
        )
      })

      act(() => {
        result.current.onRemoveCut(partAId, 'cut_a')
      })
      act(() => {
        result.current.undo()
      })

      expect(asBoard(result.current.scene.parts[0]).cuts).toHaveLength(1)
      expect((asBoard(result.current.scene.parts[1]).cuts[0] as BoxCut).pairedCutId).toBe(
        `${partAId}:cut_a`,
      )
    })
  })

  describe('onLinkCuts', () => {
    it('sets pairedCutId bidirectionally', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })

      const partAId = result.current.scene.parts[0].id
      const partBId = result.current.scene.parts[1].id

      act(() => {
        result.current.onUpdate(
          partAId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_a',
                  label: 'A',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 15 },
                  size: { x: 30, y: 40, z: 10 },
                },
              ],
            }) as Part,
        )
        result.current.onUpdate(
          partBId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_b',
                  label: 'B',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 15 },
                  size: { x: 10, y: 10, z: 10 },
                },
              ],
            }) as Part,
        )
      })

      act(() => {
        result.current.onLinkCuts(partAId, 'cut_a', partBId, 'cut_b')
      })

      expect((asBoard(result.current.scene.parts[0]).cuts[0] as BoxCut).pairedCutId).toBe(
        `${partBId}:cut_b`,
      )
      expect((asBoard(result.current.scene.parts[1]).cuts[0] as BoxCut).pairedCutId).toBe(
        `${partAId}:cut_a`,
      )
      // u/v sizes from A (+Z: u=x, v=y) propagated to B
      expect((asBoard(result.current.scene.parts[1]).cuts[0] as BoxCut).size.x).toBe(30)
      expect((asBoard(result.current.scene.parts[1]).cuts[0] as BoxCut).size.y).toBe(40)
    })

    it('undo clears both pairedCutIds', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })
      const partAId = result.current.scene.parts[0].id
      const partBId = result.current.scene.parts[1].id
      act(() => {
        result.current.onUpdate(
          partAId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_a',
                  label: 'A',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 15 },
                  size: { x: 30, y: 40, z: 10 },
                },
              ],
            }) as Part,
        )
        result.current.onUpdate(
          partBId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_b',
                  label: 'B',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 15 },
                  size: { x: 10, y: 10, z: 10 },
                },
              ],
            }) as Part,
        )
      })
      act(() => {
        result.current.onLinkCuts(partAId, 'cut_a', partBId, 'cut_b')
      })
      act(() => {
        result.current.undo()
      })
      expect((asBoard(result.current.scene.parts[0]).cuts[0] as BoxCut).pairedCutId).toBeUndefined()
      expect((asBoard(result.current.scene.parts[1]).cuts[0] as BoxCut).pairedCutId).toBeUndefined()
    })
  })

  describe('onUnlinkCuts', () => {
    it('clears pairedCutId on both sides', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })
      const partAId = result.current.scene.parts[0].id
      const partBId = result.current.scene.parts[1].id
      act(() => {
        result.current.onUpdate(
          partAId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_a',
                  label: 'A',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 15 },
                  size: { x: 20, y: 20, z: 10 },
                  pairedCutId: `${partBId}:cut_b`,
                },
              ],
            }) as Part,
        )
        result.current.onUpdate(
          partBId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_b',
                  label: 'B',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 15 },
                  size: { x: 20, y: 20, z: 10 },
                  pairedCutId: `${partAId}:cut_a`,
                },
              ],
            }) as Part,
        )
      })
      act(() => {
        result.current.onUnlinkCuts(partAId, 'cut_a')
      })
      expect((asBoard(result.current.scene.parts[0]).cuts[0] as BoxCut).pairedCutId).toBeUndefined()
      expect((asBoard(result.current.scene.parts[1]).cuts[0] as BoxCut).pairedCutId).toBeUndefined()
    })

    it('undo restores both pairedCutIds', async () => {
      const { result } = renderSeeded()
      await waitFor(() => expect(result.current.occtReady).toBe(true))
      act(() => {
        result.current.onAdd('board')
      })
      const partAId = result.current.scene.parts[0].id
      const partBId = result.current.scene.parts[1].id
      act(() => {
        result.current.onUpdate(
          partAId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_a',
                  label: 'A',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 15 },
                  size: { x: 20, y: 20, z: 10 },
                  pairedCutId: `${partBId}:cut_b`,
                },
              ],
            }) as Part,
        )
        result.current.onUpdate(
          partBId,
          (p) =>
            ({
              ...p,
              cuts: [
                {
                  id: 'cut_b',
                  label: 'B',
                  kind: 'box' as const,
                  face: '+Z' as const,
                  position: { x: 0, y: 0, z: 15 },
                  size: { x: 20, y: 20, z: 10 },
                  pairedCutId: `${partAId}:cut_a`,
                },
              ],
            }) as Part,
        )
      })
      act(() => {
        result.current.onUnlinkCuts(partAId, 'cut_a')
      })
      act(() => {
        result.current.undo()
      })
      expect((asBoard(result.current.scene.parts[0]).cuts[0] as BoxCut).pairedCutId).toBe(
        `${partBId}:cut_b`,
      )
      expect((asBoard(result.current.scene.parts[1]).cuts[0] as BoxCut).pairedCutId).toBe(
        `${partAId}:cut_a`,
      )
    })
  })

  it('exportStep builds one spec per part with a 16-element matrix and returns the worker string', async () => {
    mockExportStep.mockResolvedValue('ISO-10303-21;\nENDSEC;')
    const { result } = renderSeeded()
    const parts = result.current.scene.parts

    const text = await result.current.exportStep(parts)

    expect(text).toContain('ISO-10303-21')
    expect(mockExportStep).toHaveBeenCalledTimes(1)
    const specs = mockExportStep.mock.calls[0][0] as Array<{
      label: string
      length: number
      cuts: unknown[]
      matrix: number[]
    }>
    expect(specs).toHaveLength(parts.length)
    expect(specs[0].label).toBe(parts[0].label)
    expect(specs[0].length).toBe(parts[0].length)
    expect(specs[0].matrix).toHaveLength(16)
    expect(Array.isArray(specs[0].cuts)).toBe(true)
  })

  // Was `materials: {}`. A carcase preset names its materials instead of carrying a thickness, so
  // a scene seeded with nothing could not resolve a single panel of the first cabinet dropped into
  // it: the seed is what makes a preset usable in a brand new file.
  it('starts seeded with the preset materials, and hardware: []', () => {
    const { result } = renderHook(() => useScene())
    expect(result.current.scene.materials).toEqual(PRESET_MATERIALS)
    expect(result.current.scene.hardware).toEqual([])
  })

  it('every carcase preset dropped into a fresh scene emits its parts', () => {
    for (const preset of CARCASE_PRESETS) {
      const { result, unmount } = renderHook(() => useScene())
      act(() => result.current.onAddCarcase(preset))
      const component = result.current.scene.components[0]
      expect(
        result.current.scene.parts.filter((p) => p.parentId === component.id && p.driven).length,
        preset.name,
      ).toBeGreaterThan(0)
      unmount()
    }
  })

  it('onAdd preserves existing materials and hardware', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    act(() => {
      result.current.onUpdateMaterial('Plywood', { costPerM2: 50 })
    })
    act(() => {
      result.current.onUpdateHardware([
        {
          id: '1',
          name: 'Screw',
          qty: 10,
          unit: 'pcs',
          supplier: '',
          partNumber: '',
          unitCost: 0.5,
          notes: '',
          linkedPartIds: [],
          linkedComponentIds: [],
        },
      ])
    })
    act(() => {
      result.current.onAdd('board')
    })
    expect(result.current.scene.materials).toEqual({
      ...PRESET_MATERIALS,
      Plywood: { costPerM2: 50 },
    })
    expect(result.current.scene.hardware).toHaveLength(1)
  })

  it('onUpdateMaterial sets a material rate on the scene', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    act(() => {
      result.current.onUpdateMaterial('Plywood', { costPerM2: 40 })
    })
    expect(result.current.scene.materials).toEqual({
      ...PRESET_MATERIALS,
      Plywood: { costPerM2: 40 },
    })
  })

  it('onUpdateMaterial undo restores previous materials', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    act(() => {
      result.current.onUpdateMaterial('Plywood', { costPerM2: 40 })
    })
    act(() => {
      result.current.undo()
    })
    expect(result.current.scene.materials).toEqual(PRESET_MATERIALS)
  })

  it('onUpdateMaterial redo reapplies rate after undo', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    act(() => {
      result.current.onUpdateMaterial('Plywood', { costPerM2: 40 })
    })
    act(() => {
      result.current.undo()
    })
    act(() => {
      result.current.redo()
    })
    expect(result.current.scene.materials).toEqual({
      ...PRESET_MATERIALS,
      Plywood: { costPerM2: 40 },
    })
  })

  it('onUpdateMaterial coalesces rapid calls into one undo entry', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    act(() => {
      result.current.onUpdateMaterial('Plywood', { costPerM2: 10 })
    })
    act(() => {
      result.current.onUpdateMaterial('Plywood', { costPerM2: 20 })
    })
    act(() => {
      result.current.onUpdateMaterial('Plywood', { costPerM2: 30 })
    })
    act(() => {
      result.current.undo()
    })
    expect(result.current.scene.materials).toEqual(PRESET_MATERIALS)
  })

  it('onUpdateHardware sets hardware items', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const items = [
      {
        id: 'h1',
        name: 'Hinge',
        qty: 4,
        unit: 'pcs',
        supplier: 'Ace',
        partNumber: 'H-100',
        unitCost: 2.5,
        notes: '',
        linkedPartIds: [],
        linkedComponentIds: [],
      },
    ]
    act(() => {
      result.current.onUpdateHardware(items)
    })
    expect(result.current.scene.hardware).toEqual(items)
  })

  it('onUpdateHardware undo restores previous hardware', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const items = [
      {
        id: 'h1',
        name: 'Hinge',
        qty: 4,
        unit: 'pcs',
        supplier: '',
        partNumber: '',
        unitCost: 2.5,
        notes: '',
        linkedPartIds: [],
        linkedComponentIds: [],
      },
    ]
    act(() => {
      result.current.onUpdateHardware(items)
    })
    act(() => {
      result.current.undo()
    })
    expect(result.current.scene.hardware).toEqual([])
  })

  it('onUpdateHardware redo reapplies items after undo', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const items = [
      {
        id: 'h1',
        name: 'Hinge',
        qty: 4,
        unit: 'pcs',
        supplier: '',
        partNumber: '',
        unitCost: 2.5,
        notes: '',
        linkedPartIds: [],
        linkedComponentIds: [],
      },
    ]
    act(() => {
      result.current.onUpdateHardware(items)
    })
    act(() => {
      result.current.undo()
    })
    act(() => {
      result.current.redo()
    })
    expect(result.current.scene.hardware).toEqual(items)
  })

  it('onAdd("cylinder") adds a dowel with default Ø8 × 100', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const before = result.current.scene.parts.length
    act(() => result.current.onAdd('cylinder'))
    const added = result.current.scene.parts[result.current.scene.parts.length - 1]
    expect(result.current.scene.parts.length).toBe(before + 1)
    expect(added.kind).toBe('cylinder')
    if (added.kind === 'cylinder') {
      expect(added.diameter).toBe(8)
      expect(added.length).toBe(100)
      expect(added.label).toBe('Dowel 1')
    }
  })

  it('dowel labels do not collide after delete and re-add', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    act(() => result.current.onAdd('cylinder')) // Dowel 1
    act(() => result.current.onAdd('cylinder')) // Dowel 2
    act(() => result.current.onAdd('cylinder')) // Dowel 3
    const first = result.current.scene.parts.find(
      (p) => p.kind === 'cylinder' && p.label === 'Dowel 1',
    )!
    expect(first.label).toBe('Dowel 1')
    act(() => result.current.onRemove(first.id)) // remove Dowel 1; count now 2
    act(() => result.current.onAdd('cylinder')) // count-based: "Dowel 3" — COLLISION with existing
    const labels = result.current.scene.parts
      .filter((p) => p.kind === 'cylinder')
      .map((p) => p.label)
    expect(new Set(labels).size).toBe(labels.length) // all unique
  })

  it('onDuplicate of a dowel clones it with a new id', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    act(() => result.current.onAdd('cylinder'))
    const orig = result.current.scene.parts[result.current.scene.parts.length - 1]
    act(() => result.current.onDuplicate(orig.id))
    const clone = result.current.scene.parts[result.current.scene.parts.length - 1]
    expect(clone.id).not.toBe(orig.id)
    expect(clone.kind).toBe('cylinder')
  })
})

describe('buildSpecForPart — cylinder cuts', () => {
  it('passes dowel cuts through to the build spec', () => {
    const part: CylinderPart = {
      kind: 'cylinder',
      id: 'd1',
      label: 'Dowel 1',
      diameter: 8,
      length: 100,
      material: '',
      color: '#fff',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      rotationOrder: 'XYZ',
      cuts: [
        { kind: 'end', id: 'c1', label: 'End 1', end: '+Z', offset: 0, angle: 45, azimuth: 0 },
      ],
      visible: true,
      parentId: null,
      driven: false,
    }
    const spec = buildSpecForPart(part)
    expect(spec.kind).toBe('cylinder')
    if (spec.kind === 'cylinder') {
      expect(spec.cuts).toHaveLength(1)
      expect(spec.cuts[0]).toMatchObject({ kind: 'end', angle: 45 })
    }
  })
})

describe('useScene — joints', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBuildPart.mockResolvedValue({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    })
  })

  const hit = (partId: string, ln: { x: number; y: number; z: number }): FaceHit => ({
    partId,
    faceNormal: ln,
    faceCenter: { x: 0, y: 0, z: 0 },
    localFaceNormal: ln,
    localHitPoint: { x: 0, y: 0, z: 0 },
    hitPoint: { x: 0, y: 0, z: 0 },
  })

  // Add a housing board + a vertically-standing housed board; return their ids.
  async function twoBoards(result: { current: ReturnType<typeof useScene> }) {
    await act(async () => {
      result.current.onAdd('board')
    })
    await act(async () => {
      result.current.onAdd('board')
    })
    const [H, D] = result.current.scene.parts
    await act(async () => {
      result.current.onUpdate(D.id, (p) => ({ ...p, rotation: { x: 0, y: 90, z: 0 } }), 'rot')
    })
    return { Hid: H.id, Did: D.id }
  }

  it('onAddJoint creates a joint + derived groove in a single undo entry', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const { Hid, Did } = await twoBoards(result)

    await act(async () => {
      result.current.onAddJoint(hit(Hid, { x: 0, y: 0, z: 1 }), hit(Did, { x: 1, y: 0, z: 0 }))
    })

    expect(result.current.scene.joints).toHaveLength(1)
    const H = asBoard(result.current.scene.parts.find((p) => p.id === Hid)!)
    expect(H.cuts.some((c) => c.kind === 'box' && c.sourceJointId)).toBe(true)

    await act(async () => {
      result.current.undo()
    })
    expect(result.current.scene.joints).toHaveLength(0)
    const H2 = asBoard(result.current.scene.parts.find((p) => p.id === Hid)!)
    expect(H2.cuts.length).toBe(0)
  })

  // Characterization test. These defaults decide the real cut geometry a user gets, and
  // nothing else asserted any of them, so any refactor of the creator could change every
  // user's dado silently. Pinned here before extracting them into a shared helper.
  it('onAddJoint seeds the documented dado defaults', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const { Hid, Did } = await twoBoards(result)

    await act(async () => {
      result.current.onAddJoint(hit(Hid, { x: 0, y: 0, z: 1 }), hit(Did, { x: 1, y: 0, z: 0 }))
    })

    const joint = result.current.scene.joints[0] as DadoJoint
    // Centering the groove lands on 12.500000000000005, so this one field cannot be ===.
    expect(joint.offset).toBeCloseTo(12.5, 6)
    expect({ ...joint, id: '<uuid>', offset: '<float>' }).toEqual({
      kind: 'dado',
      id: '<uuid>',
      label: 'Dado 1',
      driven: false,
      housingPartId: Hid,
      housingFace: '+Z',
      housedPartId: Did,
      housedEnd: '+X',
      offset: '<float>',
      depth: 8, // defaultDadoDepth on a 25mm housing
      clearance: 0,
      profile: 'plain',
      tongueThickness: 13, // round(housed.thickness / 2)
      rabbetFace: '+Z',
      stopStart: 0,
      stopEnd: 0,
    })
  })

  it('onRemove of a participating part cascades the joint, single undo restores both', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const { Hid, Did } = await twoBoards(result)
    await act(async () => {
      result.current.onAddJoint(hit(Hid, { x: 0, y: 0, z: 1 }), hit(Did, { x: 1, y: 0, z: 0 }))
    })

    await act(async () => {
      result.current.onRemove(Did)
    })
    expect(result.current.scene.joints).toHaveLength(0)
    const H = asBoard(result.current.scene.parts.find((p) => p.id === Hid)!)
    expect(H.cuts.length).toBe(0)

    await act(async () => {
      result.current.undo()
    })
    expect(result.current.scene.parts.some((p) => p.id === Did)).toBe(true)
    expect(result.current.scene.joints).toHaveLength(1)
  })

  it('resizing the housed board re-derives the groove width', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const { Hid, Did } = await twoBoards(result)
    await act(async () => {
      result.current.onAddJoint(hit(Hid, { x: 0, y: 0, z: 1 }), hit(Did, { x: 1, y: 0, z: 0 }))
    })
    const grooveWidth = () => {
      const H = asBoard(result.current.scene.parts.find((p) => p.id === Hid)!)
      const g = H.cuts.find((c) => c.kind === 'box' && c.sourceJointId)
      return g && g.kind === 'box' ? g.size.x : -1
    }
    const before = grooveWidth()
    await act(async () => {
      result.current.onUpdate(Did, (p) => (p.kind === 'board' ? { ...p, thickness: 40 } : p), 'thk')
    })
    expect(grooveWidth()).not.toBe(before)
    expect(grooveWidth()).toBe(40)
  })

  it('flipping a joint to rabbeted adds the housed rabbet cut in one undo entry', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const { Hid, Did } = await twoBoards(result)
    await act(async () => {
      result.current.onAddJoint(hit(Hid, { x: 0, y: 0, z: 1 }), hit(Did, { x: 1, y: 0, z: 0 }))
    })
    const jointId = result.current.scene.joints[0].id
    const housedRabbets = () => {
      const D = result.current.scene.parts.find((p) => p.id === Did)!
      return D.kind === 'board'
        ? D.cuts.filter((c) => c.kind === 'box' && c.sourceJointId === jointId).length
        : 0
    }
    expect(housedRabbets()).toBe(0) // plain: no rabbet on the housed board

    await act(async () => {
      result.current.onUpdateJoint(jointId, (j) => ({ ...j, profile: 'rabbeted' }))
    })
    expect(housedRabbets()).toBe(1) // rabbeted: one derived cut on the housed board

    await act(async () => {
      result.current.undo()
    })
    expect(housedRabbets()).toBe(0) // single undo restores plain
    expect((result.current.scene.joints[0] as DadoJoint).profile).toBe('plain')
  })

  it('setting a stop adds the housed notch cut in one undo entry', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    const { Hid, Did } = await twoBoards(result)
    await act(async () => {
      result.current.onAddJoint(hit(Hid, { x: 0, y: 0, z: 1 }), hit(Did, { x: 1, y: 0, z: 0 }))
    })
    const jointId = result.current.scene.joints[0].id
    const housedNotches = () => {
      const D = result.current.scene.parts.find((p) => p.id === Did)!
      return D.kind === 'board'
        ? D.cuts.filter((c) => c.kind === 'box' && c.sourceJointId === jointId).length
        : 0
    }
    expect(housedNotches()).toBe(0) // through: no notch on the housed board

    await act(async () => {
      result.current.onUpdateJoint(jointId, (j) => ({ ...j, stopStart: 20 }))
    })
    expect(housedNotches()).toBe(1) // stopped: one notch on the housed board

    await act(async () => {
      result.current.undo()
    })
    expect(housedNotches()).toBe(0) // single undo restores through
    expect((result.current.scene.joints[0] as DadoJoint).stopStart).toBe(0)
  })

  it('onAddHalfLap creates a half-lap + two lap cuts in one undo entry', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    await act(async () => result.current.onAdd('board'))
    await act(async () => result.current.onAdd('board'))
    const [P, Q] = result.current.scene.parts
    // Force them coplanar + fully overlapping so the half-lap is valid (not stale),
    // independent of onAdd's default placement.
    await act(async () => {
      result.current.onUpdate(
        P.id,
        (p) => ({ ...p, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }),
        'posP',
      )
      result.current.onUpdate(
        Q.id,
        (p) => ({ ...p, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }),
        'posQ',
      )
    })
    await act(async () => {
      result.current.onAddHalfLap(P.id, Q.id)
    })
    expect(result.current.scene.joints).toHaveLength(1)
    expect(result.current.scene.joints[0].kind).toBe('halflap')
    const lapCuts = () =>
      result.current.scene.parts.filter(
        (p) => p.kind === 'board' && p.cuts.some((c) => c.kind === 'box' && c.sourceJointId),
      ).length
    expect(lapCuts()).toBe(2) // one lap cut on each board

    await act(async () => result.current.undo())
    expect(result.current.scene.joints).toHaveLength(0)
    expect(lapCuts()).toBe(0)
  })

  // Characterization test — same reasoning as the dado and mortise & tenon ones.
  it('onAddHalfLap seeds the documented half-lap defaults', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    await act(async () => result.current.onAdd('board'))
    await act(async () => result.current.onAdd('board'))
    const [P, Q] = result.current.scene.parts
    await act(async () => {
      result.current.onAddHalfLap(P.id, Q.id)
    })

    const joint = result.current.scene.joints[0] as HalfLapJoint
    expect({ ...joint, id: '<uuid>' }).toEqual({
      kind: 'halflap',
      id: '<uuid>',
      label: 'Half-lap 1',
      driven: false,
      partAId: P.id,
      partBId: Q.id,
      split: 0.5, // a true half-lap: each board keeps half its thickness
      clearance: 0,
    })
  })

  it('onAddMortiseTenon creates a mortise & tenon + cuts + seat in one undo entry', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    await act(async () => result.current.onAdd('board'))
    await act(async () => result.current.onAdd('board'))
    const [Mb, Tb] = result.current.scene.parts
    await act(async () => {
      result.current.onUpdate(
        Mb.id,
        (p) => ({ ...p, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }),
        'posM',
      )
      result.current.onUpdate(
        Tb.id,
        (p) => ({ ...p, position: { x: 0, y: 0, z: 60 }, rotation: { x: 0, y: 90, z: 0 } }),
        'posT',
      )
    })
    await act(async () => {
      result.current.onAddMortiseTenon(
        hit(Mb.id, { x: 0, y: 0, z: 1 }),
        hit(Tb.id, { x: 1, y: 0, z: 0 }),
      )
    })
    expect(result.current.scene.joints).toHaveLength(1)
    expect(result.current.scene.joints[0].kind).toBe('mortise-tenon')
    const jointCuts = () =>
      result.current.scene.parts
        .filter((p) => p.kind === 'board')
        .reduce(
          (n, p) =>
            n +
            (p.kind === 'board'
              ? p.cuts.filter((c) => c.kind === 'box' && c.sourceJointId).length
              : 0),
          0,
        )
    expect(jointCuts()).toBeGreaterThanOrEqual(2) // shoulders on tenon + pocket on mortise

    await act(async () => result.current.undo())
    expect(result.current.scene.joints).toHaveLength(0)
    expect(jointCuts()).toBe(0)
  })

  // Characterization test — same reasoning as the dado one above.
  it('onAddMortiseTenon seeds the documented mortise & tenon defaults', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    await act(async () => result.current.onAdd('board'))
    await act(async () => result.current.onAdd('board'))
    const [Mb, Tb] = result.current.scene.parts
    await act(async () => {
      result.current.onUpdate(
        Mb.id,
        (p) => ({ ...p, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }),
        'posM',
      )
      result.current.onUpdate(
        Tb.id,
        (p) => ({ ...p, position: { x: 0, y: 0, z: 60 }, rotation: { x: 0, y: 90, z: 0 } }),
        'posT',
      )
    })
    await act(async () => {
      result.current.onAddMortiseTenon(
        hit(Mb.id, { x: 0, y: 0, z: 1 }),
        hit(Tb.id, { x: 1, y: 0, z: 0 }),
      )
    })

    const joint = result.current.scene.joints[0] as MortiseTenonJoint
    // Centering on the mortise face lands on 12.500000000000005, so offsetU cannot be ===.
    expect(joint.offsetU).toBeCloseTo(12.5, 6)
    expect({ ...joint, id: '<uuid>', offsetU: '<float>' }).toEqual({
      kind: 'mortise-tenon',
      id: '<uuid>',
      label: 'Mortise & tenon 1',
      driven: false,
      mortisePartId: Mb.id,
      mortiseFace: '+Z',
      tenonPartId: Tb.id,
      tenonEnd: '+X',
      tenonLength: 17, // round(mortise.thickness * 2 / 3) on a 25mm mortise board
      tenonThickness: 8, // round(tenon.thickness / 3)
      tenonWidth: 84, // tenon.width - 2 * tenonThickness
      clearance: 0,
      through: false,
      offsetU: '<float>',
      offsetV: 50,
    })
  })

  it('onAddFingerJoint creates a finger joint + cuts on both boards + seat in one undo entry', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    await act(async () => result.current.onAdd('board'))
    await act(async () => result.current.onAdd('board'))
    const [Ab, Bb] = result.current.scene.parts
    await act(async () => {
      result.current.onUpdate(
        Ab.id,
        (p) => ({
          ...p,
          length: 200,
          width: 80,
          thickness: 18,
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
        }),
        'a',
      )
      result.current.onUpdate(
        Bb.id,
        (p) => ({
          ...p,
          length: 200,
          width: 80,
          thickness: 18,
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 90, z: 0 },
        }),
        'b',
      )
    })
    await act(async () => {
      result.current.onAddFingerJoint(
        hit(Ab.id, { x: 1, y: 0, z: 0 }),
        hit(Bb.id, { x: 1, y: 0, z: 0 }),
      )
    })
    expect(result.current.scene.joints).toHaveLength(1)
    expect(result.current.scene.joints[0].kind).toBe('finger')
    const jointCuts = () =>
      result.current.scene.parts
        .filter((p) => p.kind === 'board')
        .reduce(
          (n, p) =>
            n +
            (p.kind === 'board'
              ? p.cuts.filter((c) => c.kind === 'box' && c.sourceJointId).length
              : 0),
          0,
        )
    expect(jointCuts()).toBeGreaterThanOrEqual(2) // fingers on both boards

    await act(async () => result.current.undo())
    expect(result.current.scene.joints).toHaveLength(0)
    expect(jointCuts()).toBe(0)
  })

  // Characterization test — same reasoning as the other joint kinds.
  it('onAddFingerJoint seeds the documented finger defaults', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    await act(async () => result.current.onAdd('board'))
    await act(async () => result.current.onAdd('board'))
    const [Ab, Bb] = result.current.scene.parts
    await act(async () => {
      result.current.onUpdate(
        Ab.id,
        (p) => ({
          ...p,
          length: 200,
          width: 80,
          thickness: 18,
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
        }),
        'a',
      )
      result.current.onUpdate(
        Bb.id,
        (p) => ({
          ...p,
          length: 200,
          width: 80,
          thickness: 18,
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 90, z: 0 },
        }),
        'b',
      )
    })
    await act(async () => {
      result.current.onAddFingerJoint(
        hit(Ab.id, { x: 1, y: 0, z: 0 }),
        hit(Bb.id, { x: 1, y: 0, z: 0 }),
      )
    })

    const joint = result.current.scene.joints[0] as FingerJoint
    expect({ ...joint, id: '<uuid>' }).toEqual({
      kind: 'finger',
      id: '<uuid>',
      label: 'Finger joint 1',
      driven: false,
      partAId: Ab.id,
      endA: '+X',
      partBId: Bb.id,
      endB: '+X',
      // clamp(round(width / 2*thickness), 3, 15) — 80/(2*18) rounds to 2, so the floor applies
      fingerCount: 3,
      clearance: 0,
    })
  })

  it('onAddTongueGroove creates a tongue-groove joint + cuts on both boards + seat in one undo entry', async () => {
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    await act(async () => result.current.onAdd('board'))
    await act(async () => result.current.onAdd('board'))
    const [Gb, Tb] = result.current.scene.parts
    await act(async () => {
      result.current.onUpdate(
        Gb.id,
        (p) => ({
          ...p,
          length: 800,
          width: 150,
          thickness: 18,
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
        }),
        'g',
      )
      result.current.onUpdate(
        Tb.id,
        (p) => ({
          ...p,
          length: 800,
          width: 150,
          thickness: 18,
          position: { x: 0, y: 160, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
        }),
        't',
      )
    })
    await act(async () => {
      result.current.onAddTongueGroove(
        hit(Gb.id, { x: 0, y: 1, z: 0 }), // groove board +Y edge
        hit(Tb.id, { x: 0, y: -1, z: 0 }), // tongue board -Y edge
      )
    })
    expect(result.current.scene.joints).toHaveLength(1)
    expect(result.current.scene.joints[0].kind).toBe('tongue-groove')
    const jointCuts = () =>
      result.current.scene.parts
        .filter((p) => p.kind === 'board')
        .reduce(
          (n, p) =>
            n +
            (p.kind === 'board'
              ? p.cuts.filter((c) => c.kind === 'box' && c.sourceJointId).length
              : 0),
          0,
        )
    expect(jointCuts()).toBe(3) // 1 groove + 2 shoulders

    // Characterization of the seeded parameters — same reasoning as the other joint kinds.
    const tgJoint = result.current.scene.joints[0] as TongueGrooveJoint
    expect({ ...tgJoint, id: '<uuid>' }).toEqual({
      kind: 'tongue-groove',
      id: '<uuid>',
      label: 'Tongue & groove 1',
      driven: false,
      groovePartId: Gb.id,
      grooveEdge: '+Y',
      tonguePartId: Tb.id,
      tongueEdge: '-Y',
      tongueThickness: 6, // min(max(3, round(18/3)), 18-2)
      tongueDepth: 8, // min(8, floor(min(150,150)/2) - 1)
      clearance: 0,
    })

    await act(async () => result.current.undo())
    expect(result.current.scene.joints).toHaveLength(0)
    expect(jointCuts()).toBe(0)
  })
})

describe('selection of parts and components', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBuildPart.mockResolvedValue({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    })
  })

  it('selects a component and reports its kind', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onSelect({ kind: 'component', id: 'cmp_1' }))
    expect(result.current.selection).toEqual({ kind: 'component', id: 'cmp_1' })
  })

  it('exposes selectedId for a part selection and null for a component selection', () => {
    const { result } = renderSeeded()
    const partId = result.current.scene.parts[0].id
    act(() => result.current.onSelect({ kind: 'part', id: partId }))
    expect(result.current.selectedId).toBe(partId)
    act(() => result.current.onSelect({ kind: 'component', id: 'cmp_1' }))
    expect(result.current.selectedId).toBeNull()
  })

  it('clears both on a null selection', () => {
    const { result } = renderSeeded()
    act(() => result.current.onSelect({ kind: 'part', id: result.current.scene.parts[0].id }))
    act(() => result.current.onSelect(null))
    expect(result.current.selection).toBeNull()
    expect(result.current.selectedId).toBeNull()
  })

  it('onRemove clears a part selection for the removed part but leaves a component selection', () => {
    const partSel = renderSeeded().result
    const partId = partSel.current.scene.parts[0].id
    act(() => partSel.current.onSelect({ kind: 'part', id: partId }))
    act(() => partSel.current.onRemove(partId))
    expect(partSel.current.selection).toBeNull()

    const componentSel = renderSeeded().result
    act(() => componentSel.current.onSelect({ kind: 'component', id: 'cmp_1' }))
    act(() => componentSel.current.onRemove(componentSel.current.scene.parts[0].id))
    expect(componentSel.current.selection).toEqual({ kind: 'component', id: 'cmp_1' })
  })
})

describe('component CRUD', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBuildPart.mockResolvedValue({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    })
  })

  const halfLap = (id: string, partAId: string, partBId: string): HalfLapJoint => ({
    kind: 'halflap',
    id,
    label: id,
    driven: false,
    partAId,
    partBId,
    split: 0.5,
    clearance: 0,
  })

  it('adds a group component at top level', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddComponent(null))
    expect(result.current.scene.components).toHaveLength(1)
    expect(result.current.scene.components[0].parentId).toBeNull()
    expect(result.current.scene.components[0].kind).toBe('group')
  })

  it('nests a component under a parent', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddComponent(null))
    const parentId = result.current.scene.components[0].id
    act(() => result.current.onAddComponent(parentId))
    expect(result.current.scene.components[1].parentId).toBe(parentId)
  })

  it('deletes driven descendants but promotes detached ones to top level', () => {
    const { result } = renderSeeded()
    act(() => result.current.onAddComponent(null))
    const cmpId = result.current.scene.components[0].id
    const seed = result.current.scene.parts[0]
    act(() =>
      result.current.replaceScene({
        ...result.current.scene,
        parts: [
          { ...seed, id: 'driven1', parentId: cmpId, driven: true },
          { ...seed, id: 'mine1', parentId: cmpId, driven: false },
        ],
      }),
    )
    act(() => result.current.onRemoveComponent(cmpId))

    const ids = result.current.scene.parts.map((p) => p.id)
    expect(ids).not.toContain('driven1')
    expect(ids).toContain('mine1')
    expect(result.current.scene.parts.find((p) => p.id === 'mine1')?.parentId).toBeNull()
  })

  it('deletes nested child components too', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddComponent(null))
    const a = result.current.scene.components[0].id
    act(() => result.current.onAddComponent(a))
    act(() => result.current.onRemoveComponent(a))
    expect(result.current.scene.components).toHaveLength(0)
  })

  it('drops joints the deleted component sourced, and joints left dangling, but keeps hand-made ones', () => {
    const { result } = renderSeeded()
    act(() => result.current.onAddComponent(null))
    const cmpId = result.current.scene.components[0].id
    const seed = result.current.scene.parts[0]
    act(() =>
      result.current.replaceScene({
        ...result.current.scene,
        parts: [
          { ...seed, id: 'driven1', parentId: cmpId, driven: true },
          { ...seed, id: 'mine1', parentId: cmpId, driven: false },
          { ...seed, id: 'outside1', parentId: null, driven: false },
        ],
        joints: [
          { ...halfLap('j_sourced', 'mine1', 'outside1'), sourceComponentId: cmpId },
          halfLap('j_dangling', 'driven1', 'outside1'),
          halfLap('j_handmade', 'mine1', 'outside1'),
        ],
      }),
    )
    act(() => result.current.onRemoveComponent(cmpId))

    expect(result.current.scene.joints.map((j) => j.id)).toEqual(['j_handmade'])
  })

  it('refuses a reparent that would create a cycle', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddComponent(null))
    const a = result.current.scene.components[0].id
    act(() => result.current.onAddComponent(a))
    const b = result.current.scene.components[1].id

    act(() => result.current.onReparentComponent(a, b))

    expect(result.current.scene.components.find((c) => c.id === a)?.parentId).toBeNull()
  })

  it('undoes a component deletion, restoring its driven parts', () => {
    const { result } = renderSeeded()
    act(() => result.current.onAddComponent(null))
    const id = result.current.scene.components[0].id
    const seed = result.current.scene.parts[0]
    act(() =>
      result.current.replaceScene({
        ...result.current.scene,
        parts: [{ ...seed, id: 'driven1', parentId: id, driven: true }],
      }),
    )
    act(() => result.current.onRemoveComponent(id))
    expect(result.current.scene.components).toHaveLength(0)

    act(() => result.current.undo())
    expect(result.current.scene.components.map((c) => c.id)).toEqual([id])
    expect(result.current.scene.parts.map((p) => p.id)).toContain('driven1')
  })

  it('coalesces consecutive edits to the same component into one undo entry', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddComponent(null))
    const id = result.current.scene.components[0].id
    act(() => result.current.onUpdateComponent(id, (c) => ({ ...c, label: 'A' })))
    act(() => result.current.onUpdateComponent(id, (c) => ({ ...c, label: 'AB' })))
    act(() => result.current.onUpdateComponent(id, (c) => ({ ...c, label: 'ABC' })))

    act(() => result.current.undo())
    // one undo returns to the pre-edit label, not to 'AB'
    expect(result.current.scene.components[0].label).toBe('Group 1')
  })

  it('numbers component labels from the highest existing number', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddComponent(null))
    act(() => result.current.onAddComponent(null))
    expect(result.current.scene.components.map((c) => c.label)).toEqual(['Group 1', 'Group 2'])
  })

  it('clears the selection when the selected component is deleted', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddComponent(null))
    const cmpId = result.current.scene.components[0].id
    act(() => result.current.onSelect({ kind: 'component', id: cmpId }))
    act(() => result.current.onRemoveComponent(cmpId))
    expect(result.current.selection).toBeNull()
  })

  it('clears a selection pointing at a deleted descendant component', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddComponent(null))
    const parentId = result.current.scene.components[0].id
    act(() => result.current.onAddComponent(parentId))
    const childId = result.current.scene.components[1].id
    act(() => result.current.onSelect({ kind: 'component', id: childId }))
    act(() => result.current.onRemoveComponent(parentId))
    expect(result.current.selection).toBeNull()
  })

  it('keeps a part selection when a component is deleted', () => {
    const { result } = renderSeeded()
    act(() => result.current.onAddComponent(null))
    const cmpId = result.current.scene.components[0].id
    const partId = result.current.scene.parts[0].id
    act(() => result.current.onSelect({ kind: 'part', id: partId }))
    act(() => result.current.onRemoveComponent(cmpId))
    expect(result.current.selection).toEqual({ kind: 'part', id: partId })
  })

  // `preset.params` is one object built at module evaluation, so assigning it directly gave every
  // cabinet from a preset the same section ids — and role keys carry those ids, so two Base 600s
  // named the same openings and emitted the same `front-{sectionId}-0` role. Every consumer then
  // needed a cabinet id beside the section id to tell them apart, and the ones that forgot were
  // silently wrong rather than broken. Asserted at this seam, not just on the pure helper, because
  // this is the site that shared the object.
  it('gives two cabinets from one preset no section id in common', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))

    const ids = (c: (typeof result.current.scene.components)[number]): string[] => {
      if (c.kind !== 'carcase') return []
      const walk = (sec: CarcaseParams['section']): string[] => [
        sec.id,
        ...(sec.content.kind === 'split' ? sec.content.children.flatMap(walk) : []),
      ]
      return walk(c.params.section)
    }
    const [a, b] = result.current.scene.components.map(ids)
    expect(a.length).toBeGreaterThan(0)
    expect(a.filter((id) => b.includes(id))).toEqual([])

    // And the preset itself is untouched, so a third cabinet is not built from a mutated tree.
    expect(a.includes(CARCASE_PRESETS[0].params.section.id)).toBe(false)
  })

  // A section selection dangles the same way a component one does — it names a cabinet by id — so
  // it is cleared the same way. Undo restores the scene and not the selection, which is what was
  // measured on the component case rather than assumed.
  it('clears a section selection when its cabinet is deleted, and undo leaves it cleared', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const cabinetId = result.current.scene.components[0].id
    act(() => result.current.onSelect({ kind: 'section', cabinetId, sectionId: 'sec_x' }))
    act(() => result.current.onRemoveComponent(cabinetId))
    expect(result.current.selection).toBeNull()

    act(() => result.current.undo())
    expect(result.current.scene.components).toHaveLength(1)
    expect(result.current.selection).toBeNull()
  })

  it('keeps a section selection when a different cabinet is deleted', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const [doomed, kept] = result.current.scene.components.map((c) => c.id)
    act(() => result.current.onSelect({ kind: 'section', cabinetId: kept, sectionId: 'sec_x' }))
    act(() => result.current.onRemoveComponent(doomed))
    expect(result.current.selection).toEqual({
      kind: 'section',
      cabinetId: kept,
      sectionId: 'sec_x',
    })
  })
})

describe('deleting a component preserves where detached parts are', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBuildPart.mockResolvedValue({
      positions: new Float32Array([0, 0, 0]),
      normals: new Float32Array([0, 0, 1]),
    })
  })

  it('bakes the lost ancestor placement into a promoted part so it does not move', () => {
    const { result } = renderSeeded()
    act(() => result.current.onAddComponent(null))
    const cmpId = result.current.scene.components[0].id
    const seed = result.current.scene.parts[0]

    act(() =>
      result.current.replaceScene({
        ...result.current.scene,
        components: [
          {
            ...result.current.scene.components[0],
            position: { x: 500, y: -200, z: 30 },
            rotation: { x: 0, y: 0, z: 90 },
          },
        ],
        parts: [
          {
            ...seed,
            id: 'mine1',
            parentId: cmpId,
            driven: false,
            position: { x: 10, y: 20, z: 0 },
          },
        ],
      }),
    )

    const before = resolveWorldMatrix(
      result.current.scene.parts.find((p) => p.id === 'mine1')!,
      componentsById(result.current.scene.components),
    )

    act(() => result.current.onRemoveComponent(cmpId))

    const kept = result.current.scene.parts.find((p) => p.id === 'mine1')!
    expect(kept.parentId).toBeNull()
    const after = resolveWorldMatrix(kept, componentsById(result.current.scene.components))
    for (let i = 0; i < 16; i++) expect(after[i]).toBeCloseTo(before[i], 6)
  })

  it('leaves a top-level detached part untouched', () => {
    const { result } = renderSeeded()
    act(() => result.current.onAddComponent(null))
    const cmpId = result.current.scene.components[0].id
    const seed = result.current.scene.parts[0]
    act(() =>
      result.current.replaceScene({
        ...result.current.scene,
        parts: [
          { ...seed, id: 'inside', parentId: cmpId, driven: false },
          { ...seed, id: 'outside', parentId: null, driven: false, position: { x: 7, y: 8, z: 9 } },
        ],
      }),
    )
    act(() => result.current.onRemoveComponent(cmpId))
    const outside = result.current.scene.parts.find((p) => p.id === 'outside')!
    expect(outside.position).toEqual({ x: 7, y: 8, z: 9 })
  })
})

describe('carcase generation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBuildPart.mockResolvedValue({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    })
  })

  const base = CARCASE_PRESETS[0]

  function drivenPartsOf(scene: Scene, componentId: string): Part[] {
    return scene.parts.filter((p) => p.parentId === componentId && p.driven)
  }

  it('adds a carcase component and its driven parts', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(base))

    expect(result.current.scene.components).toHaveLength(1)
    const component = result.current.scene.components[0]
    expect(component.kind).toBe('carcase')
    expect(component.label).toBe('Base 600')

    const driven = drivenPartsOf(result.current.scene, component.id)
    expect(driven.length).toBe(
      carcaseRoles(
        base.params,
        roleThicknessFor(base.params, PRESET_MATERIALS, new Map()),
        jointKindFor([], ''),
      ).length,
    )
    expect(driven.map((p) => p.role)).toContain('left-side')
    expect(driven.every((p) => p.parentId === component.id)).toBe(true)
  })

  describe('onSetFrame', () => {
    const FRAME = { stileWidth: 44, railWidth: 32, midStileWidth: 56, midRailWidth: 38 }
    const frameBoards = (scene: Scene) => {
      const frame = scene.components.find((c) => c.kind === 'faceFrame')
      return frame === undefined ? [] : scene.parts.filter((p) => p.parentId === frame.id)
    }

    it('gives the cabinet a frame and its boards', () => {
      const { result } = renderHook(() => useScene())
      act(() => result.current.onAddCarcase(base))
      const id = result.current.scene.components[0].id
      act(() => result.current.onSetFrame(id, FRAME))
      expect(frameBoards(result.current.scene)).toHaveLength(4)
    })

    // An old file names the slot but carries no such material — the migration deliberately adds
    // none. Turning a frame on is when the cabinet first needs it, so that is when it is added:
    // otherwise the first frame on an old cabinet reads "has no thickness" and builds nothing.
    it('adds the frame material when the scene lacks it', () => {
      const { result } = renderHook(() => useScene())
      act(() => result.current.onAddCarcase(base))
      const { [DEFAULT_FRAME_MATERIAL]: _gone, ...old } = result.current.scene.materials
      void _gone
      act(() => result.current.replaceScene({ ...result.current.scene, materials: old }))
      const id = result.current.scene.components[0].id
      act(() => result.current.onSetFrame(id, FRAME))
      expect(result.current.scene.materials[DEFAULT_FRAME_MATERIAL]).toEqual(
        PRESET_MATERIALS[DEFAULT_FRAME_MATERIAL],
      )
      expect(frameBoards(result.current.scene)).toHaveLength(4)
    })

    it("never overwrites the user's own definition of it", () => {
      const { result } = renderHook(() => useScene())
      act(() => result.current.onAddCarcase(base))
      const own = { thickness: 20, costPerM2: 99 }
      act(() => result.current.onUpdateMaterial(DEFAULT_FRAME_MATERIAL, own))
      const id = result.current.scene.components[0].id
      act(() => result.current.onSetFrame(id, FRAME))
      expect(result.current.scene.materials[DEFAULT_FRAME_MATERIAL]).toEqual(own)
    })

    // One gesture, one undo: the frame and the material it brought go together.
    it('undoes the frame and the material it added in one step', () => {
      const { result } = renderHook(() => useScene())
      act(() => result.current.onAddCarcase(base))
      const { [DEFAULT_FRAME_MATERIAL]: _gone, ...old } = result.current.scene.materials
      void _gone
      act(() => result.current.replaceScene({ ...result.current.scene, materials: old }))
      const id = result.current.scene.components[0].id
      act(() => result.current.onSetFrame(id, FRAME))
      act(() => result.current.undo())
      expect(result.current.scene.materials).toEqual(old)
      expect(result.current.scene.components.some((c) => c.kind === 'faceFrame')).toBe(false)
    })

    // Half-overlay laps a stile. Without one the validator refuses the whole cabinet, so taking the
    // frame off would make the cabinet vanish — the mount goes back to overlay in the same step.
    it('takes half-overlay with it when the frame comes off', () => {
      const { result } = renderHook(() => useScene())
      act(() => result.current.onAddCarcase(base))
      const id = result.current.scene.components[0].id
      act(() => result.current.onSetFrame(id, FRAME))
      act(() =>
        result.current.onUpdateComponent(id, (c) =>
          c.kind === 'carcase' ? { ...c, params: { ...c.params, frontMount: 'half-overlay' } } : c,
        ),
      )
      act(() => result.current.onSetFrame(id, undefined))
      const cabinet = result.current.scene.components.find((c) => c.id === id)
      expect(cabinet?.kind === 'carcase' && cabinet.params.frontMount).toBe('overlay')
      expect(result.current.scene.parts.some((p) => p.role === 'left-side')).toBe(true)
    })

    it('takes the frame away again, and leaves the materials alone', () => {
      const { result } = renderHook(() => useScene())
      act(() => result.current.onAddCarcase(base))
      const id = result.current.scene.components[0].id
      act(() => result.current.onSetFrame(id, FRAME))
      const materials = result.current.scene.materials
      act(() => result.current.onSetFrame(id, undefined))
      expect(frameBoards(result.current.scene)).toEqual([])
      expect(result.current.scene.materials).toBe(materials)
    })
  })

  it('resizes driven parts when a parameter changes', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(base))
    const componentId = result.current.scene.components[0].id
    const before = asBoard(result.current.scene.parts.find((p) => p.role === 'left-side')!)

    act(() =>
      result.current.onUpdateComponent(componentId, (c) =>
        c.kind === 'carcase' ? { ...c, params: { ...c.params, depth: c.params.depth + 40 } } : c,
      ),
    )

    const after = asBoard(result.current.scene.parts.find((p) => p.role === 'left-side')!)
    expect(after.id).toBe(before.id)
    expect(after.length).toBe(before.length + 40)
  })

  it('undoes the component and every generated part in one step', () => {
    const { result } = renderHook(() => useScene())
    const partsBefore = result.current.scene.parts.length
    act(() => result.current.onAddCarcase(base))
    expect(result.current.scene.parts.length).toBeGreaterThan(partsBefore)

    act(() => result.current.undo())

    expect(result.current.scene.components).toHaveLength(0)
    expect(result.current.scene.parts).toHaveLength(partsBefore)
    expect(result.current.canUndo).toBe(false)
  })

  it('keeps the component-owned toe-kick notch through reconcileJoints', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(base))
    const componentId = result.current.scene.components[0].id

    const side = asBoard(result.current.scene.parts.find((p) => p.role === 'left-side')!)
    const notch = side.cuts.find(
      (c): c is BoxCut => c.kind === 'box' && c.sourceComponentId === componentId,
    )
    expect(notch).toBeDefined()
    expect(notch!.label).toBe('Toe Kick Notch')
    expect(notch!.size.y).toBe(base.params.toeKickHeight)
  })

  it('survives a save/load round trip and regenerates without duplicating', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(base))
    const saved = result.current.scene
    const componentId = saved.components[0].id
    const savedIds = saved.parts.map((p) => p.id).sort()

    // What useFile.buildEnvelope + serialize write to disk.
    const text = JSON.stringify(
      {
        version: FILE_FORMAT_VERSION,
        name: 'Round Trip',
        appVersion: '0.0.0',
        units: 'mm',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        camera: { position: { x: 1, y: 1, z: 1 }, target: { x: 0, y: 0, z: 0 } },
        scene: saved,
      } satisfies ZimmuFile,
      (_key, value: unknown) => (typeof value === 'number' ? parseFloat(value.toFixed(6)) : value),
      2,
    )

    const reloaded = parseFile(text).scene
    const reloadedSide = asBoard(reloaded.parts.find((p) => p.role === 'left-side')!)
    expect(reloadedSide.driven).toBe(true)
    expect(reloadedSide.parentId).toBe(componentId)
    expect(reloaded.components[0].kind).toBe('carcase')

    // replaceScene is the load path, and it runs the same pipeline as every other mutation. A
    // generator that did not recognise its own reloaded output would emit a second cabinet here.
    act(() => result.current.replaceScene(reloaded))

    expect(result.current.scene.parts.map((p) => p.id).sort()).toEqual(savedIds)
    expect(drivenPartsOf(result.current.scene, componentId)).toHaveLength(
      drivenPartsOf(saved, componentId).length,
    )
  })
})

describe('a driven part edit is reconciled immediately', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBuildPart.mockResolvedValue({
      positions: new Float32Array([0, 0, 0]),
      normals: new Float32Array([0, 0, 1]),
    })
  })

  it('does not leave a driven part disagreeing with the parameters that own it', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const side = result.current.scene.parts.find((p) => p.role === 'left-side')!
    if (side.kind !== 'board') throw new Error('expected a board')
    const generated = side.length

    // The cabinet owns a driven part's dimensions. Editing one directly must not persist — Phase 6
    // intercepts this with a "change the cabinet or detach" prompt, but until then the scene must
    // never be left in a state where a part's size disagrees with the params that generated it.
    act(() =>
      result.current.onUpdate(side.id, (p) =>
        p.kind === 'board' ? { ...p, length: p.length + 137 } : p,
      ),
    )

    const after = result.current.scene.parts.find((p) => p.id === side.id)!
    if (after.kind !== 'board') throw new Error('expected a board')
    expect(after.length).toBe(generated)
  })

  it('still lets a detached part keep a hand edit', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const side = result.current.scene.parts.find((p) => p.role === 'left-side')!
    act(() => result.current.onUpdate(side.id, (p) => ({ ...p, driven: false, role: undefined })))

    act(() =>
      result.current.onUpdate(side.id, (p) => (p.kind === 'board' ? { ...p, length: 999 } : p)),
    )

    const after = result.current.scene.parts.find((p) => p.id === side.id)!
    if (after.kind !== 'board') throw new Error('expected a board')
    expect(after.length).toBe(999)
  })
})

describe('detach', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockBuildPart.mockResolvedValue({
      positions: new Float32Array([0, 0, 0]),
      normals: new Float32Array([0, 0, 1]),
    })
  })

  it('detaches a driven part and stops regenerating it', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    // The Base 600's one adjustable shelf. A driven board like any other, so the detach contract
    // covers it — and its position follows the section rect, which the height change below moves.
    const shelf = result.current.scene.parts.find((p) => p.role?.startsWith('adj-shelf-'))!
    const cmpId = result.current.scene.components[0].id

    act(() => result.current.onDetachPart(shelf.id))
    const detached = result.current.scene.parts.find((p) => p.id === shelf.id)!
    expect(detached.driven).toBe(false)
    expect(detached.role).toBeUndefined()

    // A parameter change that would have moved it must now leave it alone.
    act(() =>
      result.current.onUpdateComponent(cmpId, (c) =>
        c.kind === 'carcase' ? { ...c, params: { ...c.params, height: 900 } } : c,
      ),
    )
    const after = result.current.scene.parts.find((p) => p.id === shelf.id)!
    expect(after.position).toEqual(detached.position)
  })

  it('applies the edit that prompted the detach in the same transition', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const side = result.current.scene.parts.find((p) => p.role === 'left-side')!

    act(() => result.current.onDetachPart(side.id, (p) => ({ ...p, length: 999 }) as Part))

    const after = result.current.scene.parts.find((p) => p.id === side.id)!
    expect(after.driven).toBe(false)
    expect(after.role).toBeUndefined()
    expect(after.kind === 'board' && after.length).toBe(999)

    // One user action, one history entry: a single undo puts the part back under its cabinet.
    act(() => result.current.undo())
    const restored = result.current.scene.parts.find((p) => p.id === side.id)!
    expect(restored.driven).toBe(true)
    expect(restored.kind === 'board' && restored.length).toBe(side.kind === 'board' && side.length)
  })

  // Detaching frees a role and orphans every joint that referenced the part. Both used to sit
  // unreconciled until some unrelated mutation happened to run the pipeline.
  it('regenerates the freed role and drops the detached part from the joints immediately', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const side = result.current.scene.parts.find((p) => p.role === 'left-side')!

    act(() => result.current.onDetachPart(side.id))

    const detached = result.current.scene.parts.find((p) => p.id === side.id)!
    expect(detached.driven).toBe(false)
    expect(detached.role).toBeUndefined()

    const fresh = result.current.scene.parts.find((p) => p.role === 'left-side')!
    expect(fresh).toBeDefined()
    expect(fresh.id).not.toBe(side.id)
    expect(fresh.driven).toBe(true)
    expect(result.current.scene.joints.some((j) => jointInvolves(j, side.id))).toBe(false)
  })

  it('leaves a detached part behind when its cabinet is deleted', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const cmpId = result.current.scene.components[0].id
    const side = result.current.scene.parts.find((p) => p.role === 'left-side')!

    act(() => result.current.onDetachPart(side.id))
    act(() => result.current.onRemoveComponent(cmpId))

    const survivor = result.current.scene.parts.find((p) => p.id === side.id)
    expect(survivor).toBeDefined()
    expect(survivor!.parentId).toBeNull()
    // Every board the cabinet was still driving goes with it.
    expect(result.current.scene.parts.filter((p) => p.driven)).toHaveLength(0)
  })

  // A detached part is promoted to top level and kept. A joint cannot be: it is a relation between
  // two of the cabinet's driven panels, and both go with the cabinet. Taking its kind does not make
  // it outlive the panels it names.
  it('takes a joint the user chose with the cabinet it belongs to', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const cmpId = result.current.scene.components[0].id
    const joint = result.current.scene.joints[0]
    const { parts, components } = result.current.scene

    act(() =>
      result.current.onUpdateJoint(
        joint.id,
        (j) => changeJointKind(j, 'dado', parts, componentsById(components)) ?? j,
      ),
    )
    const taken = result.current.scene.joints.find((j) => j.id === joint.id)!
    expect(taken.kind).toBe('dado')
    expect(taken.driven).toBe(false)

    act(() => result.current.onRemoveComponent(cmpId))

    expect(result.current.scene.joints).toHaveLength(0)
  })

  it('undoes a detach', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const id = result.current.scene.parts.find((p) => p.role === 'left-side')!.id
    act(() => result.current.onDetachPart(id))
    expect(result.current.scene.parts.find((p) => p.id === id)!.driven).toBe(false)
    act(() => result.current.undo())
    expect(result.current.scene.parts.find((p) => p.id === id)!.driven).toBe(true)
  })

  it('reports the parameter a driven dimension maps to, and null where there is none', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const side = result.current.scene.parts.find((p) => p.role === 'left-side')!
    expect(result.current.parameterFor(side.id, 'length')).toBe('depth')
    // Thickness is the panel's material now, not a cabinet parameter, so there is nothing to push
    // an edit into — the panel offers a material or an override instead.
    expect(result.current.parameterFor(side.id, 'thickness')).toBeNull()

    const bottom = result.current.scene.parts.find((p) => p.role === 'bottom')!
    expect(result.current.parameterFor(bottom.id, 'length')).toBeNull()
  })

  it('reports null for a part that is not driven', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const side = result.current.scene.parts.find((p) => p.role === 'left-side')!
    act(() => result.current.onDetachPart(side.id))
    expect(result.current.parameterFor(side.id, 'length')).toBeNull()
  })
})

describe('the regeneration pipeline', () => {
  const sceneWith = (params: CarcaseParams): Scene => ({
    parts: [],
    materials: { ...PRESET_MATERIALS },
    hardware: [],
    joints: [],
    components: [
      {
        kind: 'carcase',
        id: 'cmp_1' as ComponentId,
        label: 'Base A',
        parentId: null,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        rotationOrder: 'XYZ',
        visible: true,
        params,
      },
    ],
  })

  const drawerFronted = (): Scene => {
    const base = CARCASE_PRESETS[0].params
    return sceneWith({
      ...base,
      section: setFrontOn(base.section, base.section.id, { kind: 'drawer-front' }),
    })
  }

  const slidesIn = (s: Scene): number =>
    s.parts.filter((p) => p.kind === 'board' && p.cuts.some((c) => c.id.startsWith('slide_')))
      .length

  // One pass settles a new drawer front: its slide screws are bored by the pass that created it,
  // not by the next one. Today `carcaseMachining` reads the front cell rather than the box, so this
  // passes whichever way round the drawer and carcase stages run — it discriminates the order only
  // once the slide height is taken off the box (Task 11 of the drawer-boxes plan). It is here now
  // because it is the assertion that will catch the order then, and because a pipeline that bored
  // no slide screws at all is a regression either way.
  it('settles a new drawer front in a single pass', () => {
    const once = applyPipeline(drawerFronted())
    const twice = applyPipeline(once)
    expect(slidesIn(once)).toBeGreaterThan(0)
    expect(slidesIn(twice)).toBe(slidesIn(once))
  })

  it('gives a drawer-front opening a drawer and its five boards', () => {
    const scene = applyPipeline(drawerFronted())
    const drawers = scene.components.filter((c) => c.kind === 'drawer')
    expect(drawers).toHaveLength(1)
    const boards = scene.parts.filter((p) => p.parentId === drawers[0].id)
    expect(boards.map((p) => p.role).sort()).toEqual([
      'box-back',
      'box-bottom',
      'box-front',
      'box-left',
      'box-right',
    ])
  })

  it('leaves a cabinet with no drawer front alone', () => {
    const scene = applyPipeline(sceneWith(CARCASE_PRESETS[0].params))
    expect(scene.components.filter((c) => c.kind === 'drawer')).toHaveLength(0)
    const carcaseId = scene.components[0].id
    expect(scene.parts.every((p) => p.parentId === carcaseId)).toBe(true)
  })

  it('is idempotent with all five stages', () => {
    const once = applyPipeline(drawerFronted())
    expect(applyPipeline(once)).toEqual(once)
  })

  const FRAME = { stileWidth: 44, railWidth: 32, midStileWidth: 56, midRailWidth: 38 }
  const framed = (): Scene => sceneWith({ ...CARCASE_PRESETS[0].params, frame: FRAME })
  const frameBoardsIn = (s: Scene) => {
    const frame = s.components.find((c) => c.kind === 'faceFrame')
    return frame === undefined ? [] : s.parts.filter((p) => p.parentId === frame.id)
  }

  // Through the whole pipeline, not the stage alone: the later stages must leave the frame's
  // boards standing rather than sweeping them as parts no carcase role accounts for.
  it('gives a framed cabinet its frame and four boards', () => {
    const scene = applyPipeline(framed())
    expect(scene.components.filter((c) => c.kind === 'faceFrame')).toHaveLength(1)
    expect(
      frameBoardsIn(scene)
        .map((p) => p.role)
        .sort(),
    ).toEqual(['rail-bottom', 'rail-top', 'stile-left', 'stile-right'])
  })

  it('is idempotent on a framed cabinet', () => {
    const once = applyPipeline(framed())
    expect(applyPipeline(once)).toEqual(once)
  })

  // What makes the slice opt-in: on a frameless job the frame stage hands back the very scene it
  // was given, so nothing downstream can see that it ran.
  it('leaves a frameless job untouched by the frame stage', () => {
    const once = applyPipeline(sceneWith(CARCASE_PRESETS[0].params))
    expect(regenerateFaceFrames(once)).toBe(once)
  })
})

describe('applyPipeline placement stage', () => {
  // Two cabinets from the same preset, so the anchored one's expected x is simply the target's
  // width. `freshSectionIds` because role keys carry section ids: sharing one section object would
  // give both cabinets the same `front-{sectionId}-0` parts.
  const twoCabinets = (): Scene => {
    const base = CARCASE_PRESETS[0].params
    const mk = (id: string, anchor?: Anchor): CarcaseComponent => ({
      kind: 'carcase',
      id: id as ComponentId,
      label: id,
      parentId: null,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      rotationOrder: 'XYZ',
      visible: true,
      params: { ...base, section: freshSectionIds(base.section) },
      ...(anchor === undefined ? {} : { anchor }),
    })
    return {
      parts: [],
      materials: { ...PRESET_MATERIALS },
      hardware: [],
      joints: [],
      components: [
        mk('cmp_a'),
        mk('cmp_b', { to: 'cmp_a' as ComponentId, face: 'right', gap: 0, offset: { u: 0, v: 0 } }),
      ],
    }
  }

  it('resolves an anchored cabinet as part of one pipeline pass', () => {
    const out = applyPipeline(twoCabinets())
    const placed = out.components.find((c) => c.id === 'cmp_b')
    expect(placed?.position.x).toBe(CARCASE_PRESETS[0].params.width)
  })

  it('stays idempotent with placement in the chain', () => {
    const once = applyPipeline(twoCabinets())
    expect(applyPipeline(once)).toEqual(once)
  })
})

describe('project-local catalogue installation', () => {
  it('imports without regenerating geometry, places pinned products and supports undo/redo', () => {
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const before = result.current.scene
    act(() => {
      expect(result.current.onInstallCatalogue(packageFixture(), before)).toBe(true)
    })
    expect(result.current.scene.parts).toBe(before.parts)
    expect(result.current.scene.components).toBe(before.components)
    const installed = result.current.scene
    expect(installedDefinitions(installed.companyCatalogues)).toHaveLength(1)
    const heldPreset = installedDefinitions(installed.companyCatalogues)[0]
    act(() => result.current.undo())
    expect(result.current.scene).toBe(before)
    expect(installedDefinitions(result.current.scene.companyCatalogues)).toHaveLength(0)
    act(() => result.current.onAddCarcase(heldPreset))
    expect(result.current.scene).toBe(before)
    act(() => result.current.redo())
    expect(result.current.scene).toBe(installed)
    act(() => result.current.onAddCarcase(installedDefinitions(installed.companyCatalogues)[0]))
    const added = result.current.scene.components.at(-1) as CarcaseComponent
    expect(added.params.width).toBe(610)
    expect(added.params.carcaseMaterial).toContain('company:')
    expect(added.catalogue?.version).toBe(1)
    expect(result.current.scene.parts.some((p) => p.parentId === added.id)).toBe(true)
    expect(result.current.scene.companyCatalogues).toEqual(installed.companyCatalogues)
    act(() => result.current.onAddCarcase(installedDefinitions(installed.companyCatalogues)[0]))
    const second = result.current.scene.components.at(-1) as CarcaseComponent
    expect(second.params.section.id).not.toBe(added.params.section.id)
  })
  it('refuses a late import into a changed scene and rejects conflicts atomically', () => {
    const { result } = renderHook(() => useScene())
    const original = result.current.scene
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const changed = result.current.scene
    act(() => {
      expect(result.current.onInstallCatalogue(packageFixture(), original)).toBe(false)
    })
    expect(result.current.scene).toBe(changed)
    act(() => {
      result.current.onInstallCatalogue(packageFixture(), changed)
    })
    const imported = result.current.scene
    const bad = packageFixture()
    bad.versions[0].publishedAt = '2026-10-03T12:00:00Z'
    expect(() => result.current.onInstallCatalogue(bad, imported)).toThrow(/immutable version/)
    expect(result.current.scene).toBe(imported)
  })
})

it('keeps opening layout applications as separate undo steps and ignores stale or missing component edits', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const cabinet = result.current.scene.components.find(
    (component): component is CarcaseComponent => component.kind === 'carcase',
  )!
  const id = cabinet.id
  act(() =>
    result.current.onUpdateComponent(id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 700 } } : c,
    ),
  )
  const resized = result.current.scene
  act(() =>
    result.current.onUpdateComponent(
      id,
      (c) =>
        c.kind === 'carcase'
          ? { ...c, params: openingLayout(c.params, c.params.section.id, 'drawers') }
          : c,
      'Apply opening layout',
    ),
  )
  expect(result.current.scene.components.filter((c) => c.kind === 'drawer')).toHaveLength(3)
  const drawers = result.current.scene
  act(() =>
    result.current.onUpdateComponent(
      id,
      (c) =>
        c.kind === 'carcase'
          ? { ...c, params: openingLayout(c.params, c.params.section.id, 'double-door') }
          : c,
      'Apply opening layout',
    ),
  )
  expect(result.current.scene.components.filter((c) => c.kind === 'drawer')).toHaveLength(0)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(drawers)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(resized)
  act(() => result.current.undo())
  expect(
    (result.current.scene.components.find((c) => c.id === id) as CarcaseComponent).params.width,
  ).toBe(600)
  act(() => result.current.redo())
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(drawers)
  const before = result.current.scene
  const label = result.current.undoLabel
  act(() => result.current.onUpdateComponent(id, (c) => c, 'No-op'))
  const missing = vi.fn(() => ({ ...cabinet, label: 'Unexpected' }))
  act(() => result.current.onUpdateComponent('missing', missing, 'Missing'))
  expect(missing).not.toHaveBeenCalled()
  expect(result.current.scene).toBe(before)
  expect(result.current.undoLabel).toBe(label)
})

it('applies cabinet placement as its own undo step and refuses stale/no-op previews', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const cabinet = result.current.scene.components.find(
    (c): c is CarcaseComponent => c.kind === 'carcase',
  )!
  act(() =>
    result.current.onUpdateComponent(cabinet.id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 700 } } : c,
    ),
  )
  const resized = result.current.scene
  const first = previewPlacement(resized, cabinet.id, { ...placementDraft(cabinet), x: '100' })
  act(() => {
    expect(result.current.onApplyPlacementPreview(first)).toBe(true)
  })
  const placed = result.current.scene
  expect(placed.components.find((c) => c.id === cabinet.id)?.position.x).toBe(100)
  expect(result.current.undoLabel).toBe('Apply cabinet placement')
  act(() => {
    expect(result.current.onApplyPlacementPreview(first)).toBe(false)
  })
  expect(result.current.scene).toBe(placed)
  const current = result.current.scene.components.find(
    (c): c is CarcaseComponent => c.kind === 'carcase',
  )!
  const noop = previewPlacement(placed, current.id, placementDraft(current))
  act(() => {
    expect(result.current.onApplyPlacementPreview(noop)).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(resized)
  act(() => result.current.undo())
  expect(
    (result.current.scene.components.find((c) => c.id === cabinet.id) as CarcaseComponent).params
      .width,
  ).toBe(600)
  act(() => result.current.redo())
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(placed)
})

it('applies a multi-cabinet layout as one undo step and refuses stale or noop acceptance', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const cabinets = result.current.scene.components.filter(
    (c): c is CarcaseComponent => c.kind === 'carcase',
  )
  act(() =>
    result.current.onUpdateComponent(cabinets[0].id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 700 } } : c,
    ),
  )
  const resized = result.current.scene
  const ids = cabinets.map((c) => c.id)
  const draft = stageLayout(resized, layoutDraft(resized, ids), {
    kind: 'run',
    axis: 'x',
    gap: '25',
  })
  const preview = previewLayout(resized, draft)
  act(() => {
    expect(result.current.onApplyLayoutPreview(preview)).toBe(true)
  })
  const arranged = result.current.scene
  expect(arranged.components.find((c) => c.id === ids[1])?.position.x).toBe(725)
  expect(result.current.undoLabel).toBe('Apply cabinet layout')
  act(() => {
    expect(result.current.onApplyLayoutPreview(preview)).toBe(false)
  })
  expect(result.current.scene).toBe(arranged)
  act(() => {
    expect(
      result.current.onApplyLayoutPreview(previewLayout(arranged, layoutDraft(arranged, ids))),
    ).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(resized)
  act(() => result.current.undo())
  expect(
    (result.current.scene.components.find((c) => c.id === ids[0]) as CarcaseComponent).params.width,
  ).toBe(600)
  act(() => result.current.redo())
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(arranged)
})

it('adds a finishing board as a separate undo step, retains it after resizing and rejects stale previews', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const cabinet = result.current.scene.components.find(
    (c): c is CarcaseComponent => c.kind === 'carcase',
  )!
  act(() =>
    result.current.onUpdateComponent(cabinet.id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 700 } } : c,
    ),
  )
  const resized = result.current.scene
  const preview = previewFinishing(resized, cabinet.id, finishingDraft(resized, cabinet.id))
  act(() => {
    expect(result.current.onApplyFinishingPreview(preview)).toBe(true)
  })
  const added = result.current.scene
  const manual = added.parts.find((p) => p.parentId === cabinet.id && !p.driven)!
  expect(manual.kind).toBe('board')
  expect(manual.length).toBe(700)
  expect(result.current.undoLabel).toBe('Add finishing board')
  act(() => {
    expect(result.current.onApplyFinishingPreview(preview)).toBe(false)
  })
  expect(result.current.scene).toBe(added)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(resized)
  act(() => result.current.undo())
  expect(
    (result.current.scene.components.find((c) => c.id === cabinet.id) as CarcaseComponent).params
      .width,
  ).toBe(600)
  act(() => result.current.redo())
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(added)
  act(() =>
    result.current.onUpdateComponent(cabinet.id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 800 } } : c,
    ),
  )
  expect(result.current.scene.parts.find((p) => p.id === manual.id)).toEqual(manual)
})

it('applies coordinated fronts and drawers in one separate undo step and refuses stale previews', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const cabinet = result.current.scene.components.find(
    (c): c is CarcaseComponent => c.kind === 'carcase',
  )!
  act(() =>
    result.current.onUpdateComponent(cabinet.id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 700 } } : c,
    ),
  )
  const resized = result.current.scene,
    ids = frontTargets(resized, cabinet.id).map((t) => t.id)
  let draft = stageFront(resized, cabinet.id, emptyFrontsDraft(), ids, 'drawer-front')
  draft = stageDrawer(resized, cabinet.id, draft, ids, { kind: 'height', value: '100' })
  const preview = previewFronts(resized, cabinet.id, draft)
  act(() => {
    expect(result.current.onApplyFrontsPreview(preview)).toBe(true)
  })
  const changed = result.current.scene
  expect(changed.components.some((c) => c.kind === 'drawer' && c.params.boxHeight === 100)).toBe(
    true,
  )
  expect(result.current.undoLabel).toBe('Apply fronts and drawers')
  act(() => {
    expect(result.current.onApplyFrontsPreview(preview)).toBe(false)
  })
  expect(result.current.scene).toBe(changed)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(resized)
  act(() => result.current.undo())
  expect(
    (result.current.scene.components.find((c) => c.id === cabinet.id) as CarcaseComponent).params
      .width,
  ).toBe(600)
  act(() => result.current.redo())
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(changed)
})

it('keeps linked finishing creation, resize, edit, detach and delete in separate undo steps', () => {
  mockBuildPart.mockReset().mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const cabinet = result.current.scene.components.find(
    (c): c is CarcaseComponent => c.kind === 'carcase',
  )!
  const s = result.current.scene
  act(() => {
    expect(
      result.current.onApplyFinishingPreview(
        previewFinishing(s, cabinet.id, { ...finishingDraft(s, cabinet.id), follow: true }),
      ),
    ).toBe(true)
  })
  const linked = result.current.scene.parts.find(
    (p): p is BoardPart => p.kind === 'board' && !!p.finishing,
  )!
  act(() =>
    result.current.onUpdateComponent(cabinet.id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 800 } } : c,
    ),
  )
  const resized = result.current.scene
  expect(resized.parts.find((p) => p.id === linked.id)?.length).toBe(800)
  const edit = previewFinishing(
    resized,
    cabinet.id,
    { ...linked.finishing!.draft, right: '20' },
    linked.id,
  )
  act(() => {
    expect(result.current.onApplyFinishingPreview(edit)).toBe(true)
  })
  expect(result.current.undoLabel).toBe('Update finishing board')
  expect(result.current.scene.parts.find((p) => p.id === linked.id)?.length).toBe(820)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(resized)
  act(() => result.current.redo())
  const edited = result.current.scene
  const request = previewFinishing(edited, cabinet.id, linked.finishing!.draft, linked.id)
  act(() => {
    expect(result.current.onApplyFinishingPreview({ ...request, action: 'detach' })).toBe(true)
  })
  expect(result.current.undoLabel).toBe('Detach finishing board')
  expect(
    (result.current.scene.parts.find((p) => p.id === linked.id) as BoardPart).finishing,
  ).toBeUndefined()
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(edited)
  act(() => {
    expect(result.current.onApplyFinishingPreview({ ...request, action: 'delete' })).toBe(true)
  })
  expect(result.current.undoLabel).toBe('Delete finishing board')
  expect(result.current.scene.parts.some((p) => p.id === linked.id)).toBe(false)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(edited)
  act(() => result.current.onUpdate(linked.id, (p) => ({ ...p, length: 100 })))
  expect(
    (result.current.scene.parts.find((p) => p.id === linked.id) as BoardPart).finishing,
  ).toBeUndefined()
  act(() => result.current.undo())
  expect(
    (result.current.scene.parts.find((p) => p.id === linked.id) as BoardPart).finishing,
  ).toBeDefined()
  act(() => result.current.onRemoveComponent(cabinet.id))
  const promoted = result.current.scene.parts.find((p) => p.id === linked.id) as BoardPart
  expect(promoted.parentId).toBeNull()
  expect(promoted.finishing).toBeUndefined()
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(edited)
  act(() => result.current.onDuplicate(linked.id))
  const duplicate = result.current.scene.parts.find(
    (p): p is BoardPart => p.kind === 'board' && !p.driven && p.id !== linked.id,
  )!
  expect(duplicate.finishing).toBeUndefined()
})

it('applies, undoes and redoes pull drilling as one step, keeps stable IDs and copies fixed geometry', () => {
  mockBuildPart.mockReset().mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const cabinet = result.current.scene.components.find(
    (c): c is CarcaseComponent => c.kind === 'carcase',
  )!
  const s = result.current.scene,
    ids = pullTargets(s, cabinet.id).map((t) => t.id)
  const p = previewPulls(s, cabinet.id, stagePull(s, cabinet.id, {}, ids, defaultPull()))
  act(() => {
    expect(result.current.onApplyPullPreview(p)).toBe(true)
  })
  const added = result.current.scene
  expect(result.current.undoLabel).toBe('Apply cabinet hardware')
  expect(pullTargets(added, cabinet.id).map((t) => t.id)).toEqual(ids)
  act(() => {
    expect(result.current.onApplyPullPreview(p)).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(s)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(added)
  act(() =>
    result.current.onUpdateComponent(cabinet.id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 800 } } : c,
    ),
  )
  expect(pullTargets(result.current.scene, cabinet.id)[0].part.frontPull).toEqual(defaultPull())
  act(() => result.current.onDuplicate(ids[0]))
  const clone = result.current.scene.parts.find(
    (p) => p.kind === 'board' && p.id !== ids[0] && !p.driven,
  ) as BoardPart
  expect(clone).toBeDefined()
  expect(clone.frontPull).toBeUndefined()
  expect(clone.role).toBeUndefined()
  act(() =>
    result.current.onUpdateComponent(cabinet.id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 900 } } : c,
    ),
  )
  expect(result.current.scene.parts.find((p) => p.id === clone.id)).toEqual(clone)
  expect(pullTargets(result.current.scene, cabinet.id)[0].part.id).toBe(ids[0])
})

it('keeps run worktop creation, source resize, edit, detach and deletion in separate undo steps', () => {
  mockBuildPart.mockReset().mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const cabinets = result.current.scene.components.filter(
      (c): c is CarcaseComponent => c.kind === 'carcase',
    ),
    [a, b] = cabinets
  act(() =>
    result.current.onUpdateComponent(b.id, (c) => ({
      ...c,
      position: { x: 600, y: 0, z: 0 },
      anchor: { to: a.id, face: 'right', gap: 0, offset: { u: 0, v: 0 } },
    })),
  )
  const before = result.current.scene,
    d = { ...runWorktopDraft(before, a.id), memberIds: [a.id, b.id] }
  act(() => {
    expect(result.current.onApplyRunWorktopPreview(previewRunWorktop(before, d))).toBe(true)
  })
  const top = result.current.scene.parts.find(
    (p): p is BoardPart => p.kind === 'board' && !!p.runWorktop,
  )!
  expect(top).toBeDefined()
  expect(result.current.undoLabel).toBe('Add run worktop')
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  act(() =>
    result.current.onUpdateComponent(a.id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 800 } } : c,
    ),
  )
  expect(result.current.scene.parts.find((p) => p.id === top.id)?.length).toBe(1400)
  const resized = result.current.scene
  act(() => {
    expect(
      result.current.onApplyRunWorktopPreview(
        previewRunWorktop(resized, { ...d, left: '20' }, top.id),
      ),
    ).toBe(true)
  })
  expect(result.current.undoLabel).toBe('Update run worktop')
  expect(result.current.scene.parts.find((p) => p.id === top.id)?.length).toBe(1420)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(resized)
  const request = previewRunWorktop(resized, d, top.id)
  act(() => {
    expect(result.current.onApplyRunWorktopPreview({ ...request, action: 'detach' })).toBe(true)
  })
  expect(
    (result.current.scene.parts.find((p) => p.id === top.id) as BoardPart).runWorktop,
  ).toBeUndefined()
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(resized)
  act(() => {
    expect(result.current.onApplyRunWorktopPreview({ ...request, action: 'delete' })).toBe(true)
  })
  expect(result.current.scene.parts.some((p) => p.id === top.id)).toBe(false)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(resized)
  act(() => result.current.onDuplicate(top.id))
  expect(
    result.current.scene.parts
      .filter((p): p is BoardPart => p.kind === 'board' && !p.driven && p.id !== top.id)
      .every((p) => !p.runWorktop),
  ).toBe(true)
  act(() => result.current.undo())
  act(() => result.current.onUpdate(top.id, (p) => ({ ...p, length: 100 })))
  expect(
    (result.current.scene.parts.find((p) => p.id === top.id) as BoardPart).runWorktop,
  ).toBeUndefined()
})

it('applies worktop machining in one step, locks derived cuts, revalidates size and duplicates fixed geometry', () => {
  mockBuildPart.mockReset().mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const cabinet = result.current.scene.components.find(
    (c): c is CarcaseComponent => c.kind === 'carcase',
  )!
  const s = result.current.scene
  act(() => {
    expect(
      result.current.onApplyFinishingPreview(
        previewFinishing(s, cabinet.id, { ...finishingDraft(s, cabinet.id), follow: true }),
      ),
    ).toBe(true)
  })
  const top = result.current.scene.parts.find(
      (p): p is BoardPart => p.kind === 'board' && !!p.finishing,
    )!,
    before = result.current.scene
  const recipe = { version: 1 as const, features: [defaultWorktopFeature('opening')] }
  act(() => {
    expect(
      result.current.onApplyWorktopMachiningPreview(
        previewWorktopMachining(before, top.id, recipe),
      ),
    ).toBe(true)
  })
  const applied = result.current.scene
  expect(result.current.undoLabel).toBe('Apply worktop machining')
  expect(applied.parts.find((p) => p.id === top.id)?.cuts).toHaveLength(1)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(applied)
  act(() => result.current.onUpdateCut(top.id, 'wm_opening', (c) => ({ ...c, label: 'forged' })))
  act(() => result.current.onRemoveCut(top.id, 'wm_opening'))
  act(() => result.current.onLinkCuts(top.id, 'wm_opening', top.id, 'wm_opening'))
  expect(result.current.scene).toEqual(applied)
  act(() =>
    result.current.onUpdateComponent(cabinet.id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 150 } } : c,
    ),
  )
  expect(result.current.scene.parts.find((p) => p.id === top.id)?.cuts).toEqual([])
  expect(
    (result.current.scene.parts.find((p) => p.id === top.id) as BoardPart).worktopMachining,
  ).toBeDefined()
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(applied)
  act(() => result.current.onDuplicate(top.id))
  const duplicate = result.current.scene.parts.find(
    (p): p is BoardPart => p.kind === 'board' && !p.driven && p.id !== top.id,
  )!
  expect(duplicate.worktopMachining).toBeUndefined()
  expect(duplicate.cuts).toHaveLength(1)
  expect(duplicate.cuts[0].id).not.toBe('wm_opening')
})

it('applies hinge/runner settings as one step, follows resize and duplicates fixed front geometry', () => {
  mockBuildPart.mockReset().mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const cabinet = result.current.scene.components.find(
    (c): c is CarcaseComponent => c.kind === 'carcase',
  )!
  act(() =>
    result.current.onUpdateComponent(cabinet.id, (c) =>
      c.kind === 'carcase'
        ? {
            ...c,
            params: {
              ...c.params,
              section: { ...c.params.section, front: { kind: 'door', leaves: 1, hinge: 'left' } },
            },
          }
        : c,
    ),
  )
  const before = result.current.scene,
    id = motionDoors(before, cabinet.id)[0].id
  const draft = stageHinges(before, cabinet.id, emptyMotionDraft(), [id], {
    ...defaultHingeLayout(),
    countMode: 'manual',
    count: 3,
  })
  act(() => {
    expect(result.current.onApplyMotionPreview(previewMotion(before, cabinet.id, draft))).toBe(true)
  })
  const applied = result.current.scene
  expect(result.current.undoLabel).toBe('Apply hinges and runners')
  expect((applied.parts.find((p) => p.id === id) as BoardPart).hingeLayout?.count).toBe(3)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(applied)
  act(() =>
    result.current.onUpdateComponent(cabinet.id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, height: 1000 } } : c,
    ),
  )
  const resized = result.current.scene,
    front = resized.parts.find((p) => p.id === id)!
  expect(
    front.cuts.some((c) => c.kind === 'hole-array' && c.id.startsWith('cups_') && c.count === 3),
  ).toBe(true)
  act(() => result.current.onDuplicate(id))
  const clone = result.current.scene.parts.find(
    (p): p is BoardPart => p.kind === 'board' && p.id !== id && !p.driven,
  )!
  expect(clone).toBeDefined()
  expect(clone.hingeLayout).toBeUndefined()
  expect(clone.role).toBeUndefined()
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(resized)
})

it('fits cabinet widths and placements in one independent undo step', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const ids = result.current.scene.components.filter((c) => c.kind === 'carcase').map((c) => c.id)
  act(() =>
    result.current.onUpdateComponent(ids[0], (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 700 } } : c,
    ),
  )
  const before = result.current.scene
  const preview = previewRunFit(before, { ...runFitDraft(ids), target: '1800', detach: true })
  expect(preview.errors).toEqual([])
  act(() => {
    expect(result.current.onApplyRunFitPreview(preview)).toBe(true)
  })
  const after = result.current.scene
  expect(result.current.undoLabel).toBe('Fit cabinet run')
  expect(
    (after.components.find((c) => c.id === ids[1]) as CarcaseComponent).params.width,
  ).toBeCloseTo(900)
  act(() => {
    expect(result.current.onApplyRunFitPreview(preview)).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(after)
})

it('applies cabinet interiors in one independent undo step and refuses stale or unchanged previews', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const cabinet = result.current.scene.components.find(
    (c): c is CarcaseComponent => c.kind === 'carcase',
  )!
  act(() =>
    result.current.onUpdateComponent(cabinet.id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: 700 } } : c,
    ),
  )
  const before = result.current.scene,
    id = interiorTargets(before, cabinet.id)[0].id
  const preview = previewInteriors(before, cabinet.id, { [id]: interiorDefaults(2) })
  expect(preview.errors).toEqual([])
  act(() => {
    expect(result.current.onApplyInteriorsPreview(preview)).toBe(true)
  })
  const after = result.current.scene
  expect(result.current.undoLabel).toBe('Apply cabinet interiors')
  act(() => {
    expect(result.current.onApplyInteriorsPreview(preview)).toBe(false)
  })
  const noop = previewInteriors(after, cabinet.id, { [id]: interiorDefaults(2) })
  act(() => {
    expect(result.current.onApplyInteriorsPreview(noop)).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(after)
})

it('adds and edits a linked run plinth as independent undo steps with profile-specific labels', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const ids = result.current.scene.components.filter((c) => c.kind === 'carcase').map((c) => c.id)
  act(() =>
    result.current.onUpdateComponent(ids[1], (c) => ({
      ...c,
      position: { x: 600, y: 0, z: 0 },
      anchor: { to: ids[0], face: 'right', gap: 0, offset: { u: 0, v: 0 } },
    })),
  )
  const before = result.current.scene
  const d = { ...runPanelDraft(before, ids[0]), memberIds: ids },
    p = previewRunPanel(before, d)
  expect(p.errors).toEqual([])
  act(() => {
    expect(result.current.onApplyRunWorktopPreview(p)).toBe(true)
  })
  expect(result.current.undoLabel).toBe('Add run plinth')
  const added = result.current.scene,
    board = added.parts.find((p) => p.kind === 'board' && p.runWorktop?.draft.profile === 'plinth')!
  const edit = previewRunPanel(added, { ...d, label: 'New plinth' }, board.id)
  act(() => {
    expect(result.current.onApplyRunWorktopPreview(edit)).toBe(true)
  })
  expect(result.current.undoLabel).toBe('Update run plinth')
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(added)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(added)
})

it.each(['materials', 'edges'] as const)(
  'applies cabinet %s with one independent undo and redo step',
  (mode) => {
    mockBuildPart.mockResolvedValue({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    })
    const { result } = renderHook(() => useScene())
    act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
    const cabinet = result.current.scene.components.find(
      (c): c is CarcaseComponent => c.kind === 'carcase',
    )!
    const before = result.current.scene,
      p = before.parts.find((p) => p.role === 'left-side')!
    const draft =
      mode === 'materials'
        ? stageMaterials(before, cabinet.id, {}, [p.id], { grain: 'width' })
        : stageEdges(before, cabinet.id, {}, [p.id], ['x0'], null)
    const preview = previewMaterials(before, cabinet.id, draft, mode)
    expect(preview.errors).toEqual([])
    act(() => {
      expect(result.current.onApplyMaterialsPreview(preview)).toBe(true)
    })
    const after = result.current.scene
    expect(result.current.undoLabel).toBe(
      mode === 'materials' ? 'Apply cabinet materials' : 'Apply cabinet edgebanding',
    )
    act(() => {
      expect(result.current.onApplyMaterialsPreview(preview)).toBe(false)
    })
    act(() => {
      expect(
        result.current.onApplyMaterialsPreview(previewMaterials(after, cabinet.id, draft, mode)),
      ).toBe(false)
    })
    act(() => result.current.undo())
    expect(result.current.scene).toEqual(before)
    act(() => result.current.redo())
    expect(result.current.scene).toEqual(after)
  },
)

it('saves and removes appliance bays in independent undo steps and rejects stale previews', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const c = result.current.scene.components.find(
    (c): c is CarcaseComponent => c.kind === 'carcase',
  )!
  const before = result.current.scene,
    bay = defaultApplianceBay('appliance', c.id, applianceOpenings(before, c.id)[0].id),
    p = previewAppliance(before, bay)
  expect(p.errors).toEqual([])
  act(() => {
    expect(result.current.onApplyAppliancePreview(p)).toBe(true)
  })
  const after = result.current.scene
  expect(result.current.undoLabel).toBe('Save appliance bay')
  act(() => {
    expect(result.current.onApplyAppliancePreview(p)).toBe(false)
  })
  act(() => {
    expect(result.current.onApplyAppliancePreview(previewAppliance(after, bay))).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(after)
  act(() => {
    expect(result.current.onApplyAppliancePreview(previewAppliance(after, bay, 'delete'))).toBe(
      true,
    )
  })
  expect(result.current.scene.applianceBays).toBeUndefined()
  expect(result.current.undoLabel).toBe('Remove appliance bay')
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(after)
})
it('applies service openings atomically, locks cuts, follows resize and duplicates fixed cuts', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const cabinet = result.current.scene.components.find(
      (c): c is CarcaseComponent => c.kind === 'carcase',
    )!,
    before = result.current.scene
  const b = before.parts.find((p): p is BoardPart => p.kind === 'board' && p.role === 'back')!,
    recipe = {
      version: 1 as const,
      features: [
        defaultServiceFeature('test-hole'),
        { ...defaultServiceFeature('test-slot', 'rectangle'), length: 20, width: 20, x: 150 },
      ],
    },
    p = previewService(before, cabinet.id, b.id, recipe)
  expect(p.errors).toEqual([])
  act(() => {
    expect(result.current.onApplyServicePreview(p)).toBe(true)
  })
  const after = result.current.scene
  expect(result.current.undoLabel).toBe('Apply service openings')
  act(() => {
    expect(result.current.onApplyServicePreview(p)).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(after)
  const id = serviceCutId('test-hole', 0)
  act(() => result.current.onUpdateCut(b.id, id, (c) => ({ ...c, label: 'wrong' })))
  act(() => result.current.onRemoveCut(b.id, id))
  act(() => result.current.onLinkCuts(b.id, id, b.id, id))
  act(() =>
    result.current.onLinkCuts(
      b.id,
      serviceCutId('test-slot', 0),
      b.id,
      serviceCutId('test-slot', 0),
    ),
  )
  expect(result.current.scene).toEqual(after)
  act(() =>
    result.current.onUpdateComponent(cabinet.id, (c) =>
      c.kind === 'carcase' ? { ...c, params: { ...c.params, width: c.params.width + 100 } } : c,
    ),
  )
  const current = result.current.scene.parts.find(
    (p): p is BoardPart => p.kind === 'board' && p.id === b.id,
  )!
  const cut = current.cuts.find((c) => c.id === id)!,
    oldCut = after.parts.find((p) => p.id === b.id)!.cuts.find((c) => c.id === id)!
  expect(
    cut.kind === 'hole-array' && oldCut.kind === 'hole-array' && cut.start.y - oldCut.start.y,
  ).toBe(50)
  act(() => result.current.onDuplicate(b.id))
  const duplicate = result.current.scene.parts.find(
    (p): p is BoardPart => p.kind === 'board' && p.label === b.label && p.id !== b.id,
  )!
  expect(duplicate.serviceMachining).toBeUndefined()
  expect(duplicate.driven).toBe(false)
  expect(duplicate.role).toBeUndefined()
  expect(duplicate.cuts.some((c) => c.id === id)).toBe(false)
  const count = duplicate.cuts.length
  act(() =>
    result.current.onUpdate(duplicate.id, (p) =>
      p.kind === 'board' ? { ...p, width: p.width + 10 } : p,
    ),
  )
  expect(result.current.scene.parts.find((p) => p.id === duplicate.id)!.cuts).toHaveLength(count)
})
it('rebuilds service cuts when a manual linked panel is edited through normal part tools', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.onAddCarcase(CARCASE_PRESETS[0]))
  const c = result.current.scene.components.find(
      (c): c is CarcaseComponent => c.kind === 'carcase',
    )!,
    before = result.current.scene
  act(() => {
    expect(
      result.current.onApplyFinishingPreview(
        previewFinishing(before, c.id, { ...finishingDraft(before, c.id), follow: true }),
      ),
    ).toBe(true)
  })
  const part = result.current.scene.parts.find(
      (p): p is BoardPart => p.kind === 'board' && !!p.finishing,
    )!,
    recipe = { version: 1 as const, features: [defaultServiceFeature('manual-service')] }
  act(() => {
    expect(
      result.current.onApplyServicePreview(
        previewService(result.current.scene, c.id, part.id, recipe),
      ),
    ).toBe(true)
  })
  const original = result.current.scene.parts
    .find((p) => p.id === part.id)!
    .cuts.find((c) => c.id === serviceCutId('manual-service', 0))!
  act(() =>
    result.current.onUpdate(part.id, (p) =>
      p.kind === 'board' ? { ...p, length: p.length + 100 } : p,
    ),
  )
  const edited = result.current.scene.parts
    .find((p) => p.id === part.id)!
    .cuts.find((c) => c.id === original.id)!
  expect(
    edited.kind === 'hole-array' &&
      original.kind === 'hole-array' &&
      edited.start.x - original.start.x,
  ).toBe(50)
})

it('applies entire corner assemblies in one undo step and protects owned board fields', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const { result } = renderHook(() => useScene())
  act(() => result.current.replaceScene(cornerScene()))
  const before = result.current.scene,
    d = cornerDraft(before, 'a')
  d.legs[1].run.memberIds = ['b']
  const p = previewCorner(before, d)
  act(() => {
    expect(result.current.onApplyCornerPreview(p)).toBe(true)
  })
  const applied = result.current.scene,
    owned = applied.parts.filter((p): p is BoardPart => p.kind === 'board' && !!p.cornerPanel)
  expect(owned).toHaveLength(2)
  expect(result.current.undoLabel).toBe('Apply corner assembly')
  act(() => {
    expect(result.current.onApplyCornerPreview(p)).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(applied)
  for (const change of [
    { length: 999 },
    { label: 'wrong' },
    { material: 'wrong' },
    { grain: 'free' },
    { edgeBanding: { x0: null } },
  ]) {
    act(() => result.current.onUpdate(owned[0].id, (p) => ({ ...p, ...change }) as Part))
    expect(result.current.scene).toEqual(applied)
  }
  act(() => result.current.onDuplicate(owned[0].id))
  const duplicate = result.current.scene.parts.find(
    (p): p is BoardPart => p.kind === 'board' && p.id !== owned[0].id && p.label === owned[0].label,
  )!
  expect(duplicate.cornerPanel).toBeUndefined()
  expect(duplicate.driven).toBe(false)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(applied)
  const current = result.current.scene,
    request = previewCorner(current, d, owned[0].cornerPanel!.assemblyId)
  act(() => {
    expect(result.current.onApplyCornerPreview({ ...request, action: 'detach' })).toBe(true)
  })
  expect(
    result.current.scene.parts.filter((p) => p.kind === 'board' && p.cornerPanel),
  ).toHaveLength(0)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(applied)
  act(() => {
    expect(result.current.onApplyCornerPreview({ ...request, action: 'delete' })).toBe(true)
  })
  expect(result.current.scene.parts).toHaveLength(before.parts.length)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(applied)
})

it('applies room runs and wall fillers in single scene history steps without changing project history', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const f = installationFixture(),
    projectBefore = JSON.stringify(f.project),
    { result } = renderHook(() => useScene())
  act(() => result.current.replaceScene(f.scene))
  const before = result.current.scene,
    d = { ...installationDraft(f.project, before), memberIds: ['a', 'b'], from: 'end' as const },
    preview = previewInstallation(before, f.project, d)
  expect(preview.errors).toEqual([])
  act(() => {
    expect(result.current.onApplyInstallationPreview(f.project, preview)).toBe(true)
  })
  const installed = result.current.scene
  expect(result.current.undoLabel).toBe('Apply room installation')
  expect(installed.installations).toHaveLength(1)
  act(() => {
    expect(result.current.onApplyInstallationPreview(f.project, preview)).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(installed)
  f.room.geometry!.walls[0].end.x = 4000
  act(() => result.current.syncRoomInstallationSources(f.project))
  const moved = result.current.scene,
    cab = (s: Scene) => s.components.find((c) => c.id === 'a')!
  expect(cab(moved).position.x - cab(installed).position.x).toBeCloseTo(1000)
  expect(result.current.undoLabel).toBe('Apply room installation')
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  const filler = previewWallFiller(before, f.project, {
    ...wallFillerDraft(f.project, before),
    wallId: 'left',
  })
  expect(filler.errors).toEqual([])
  act(() => {
    expect(result.current.onApplyWallFillerPreview(f.project, filler)).toBe(true)
  })
  const filled = result.current.scene,
    part = filled.parts.find((p): p is BoardPart => p.kind === 'board' && !!p.wallFiller)!
  expect(part.width).toBe(98)
  expect(result.current.undoLabel).toBe('Apply wall filler')
  act(() =>
    result.current.onUpdate(part.id, (p) => (p.kind === 'board' ? { ...p, width: 999 } : p)),
  )
  expect(result.current.scene).toEqual(filled)
  act(() => result.current.onDuplicate(part.id))
  const duplicate = result.current.scene.parts.find(
    (p): p is BoardPart => p.kind === 'board' && p.id !== part.id && p.label === part.label,
  )!
  expect(duplicate.wallFiller).toBeUndefined()
  expect(duplicate.driven).toBe(false)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(filled)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(filled)
  expect(JSON.stringify(f.project)).not.toBe(projectBefore) // Only the deliberate wall edit above changed project data.
  expect(f.project.areas[0].rooms[0].geometry!.walls[0].end.x).toBe(4000)
})

it('saves opening motion settings in one undo step without changing manufacturing poses', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const s = openingMotionScene(),
    project = defaultProject(s, 'Motion'),
    { result } = renderHook(() => useScene())
  act(() => result.current.replaceScene(s))
  const before = result.current.scene,
    settings = {
      ...defaultOpeningMotion(),
      entries: openingTargets(before).map(defaultOpeningSetting),
    },
    request = previewOpeningSettings(before, project, settings)
  act(() => {
    expect(result.current.onApplyOpeningPreview(project, request)).toBe(true)
  })
  const after = result.current.scene
  expect(after.openingMotion).toEqual(settings)
  expect(after.parts).toEqual(before.parts)
  expect(after.components).toEqual(before.components)
  expect(result.current.undoLabel).toBe('Apply opening motion settings')
  act(() => {
    expect(result.current.onApplyOpeningPreview(project, request)).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(after)
})

it('applies grain groups and detaches in atomic history steps while guarding owned grain and duplication', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const f = grainFixture(),
    { result } = renderHook(() => useScene())
  act(() => result.current.replaceScene(f.scene))
  const before = result.current.scene,
    draft = { ...f.draft, direction: 'horizontal' as const },
    request = previewGrainMatch(before, f.project, draft)
  act(() => {
    expect(result.current.onApplyGrainMatchPreview(f.project, request)).toBe(true)
  })
  const after = result.current.scene,
    matched = after.parts.filter((p): p is BoardPart => p.kind === 'board' && !!p.grainMatch)
  expect(matched).toHaveLength(2)
  expect(matched.every((p) => p.grain === 'width')).toBe(true)
  expect(after.parts.map((p) => p.position)).toEqual(before.parts.map((p) => p.position))
  expect(result.current.undoLabel).toBe('Apply grain matching group')
  act(() => {
    expect(result.current.onApplyGrainMatchPreview(f.project, request)).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(after)
  act(() =>
    result.current.onUpdate(matched[0].id, (p) =>
      p.kind === 'board' ? { ...p, grain: 'free' } : p,
    ),
  )
  expect(result.current.scene).toBe(after)
  act(() => result.current.onDuplicate(matched[0].id))
  const duplicate = result.current.scene.parts.find(
    (p) => !after.parts.some((a) => a.id === p.id),
  ) as BoardPart
  expect(duplicate.grainMatch).toBeUndefined()
  expect(duplicate.driven).toBe(false)
  expect(duplicate.role).toBeUndefined()
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(after)
  const detach = {
    ...previewGrainMatch(after, f.project, draft, after.grainMatches![0].id),
    action: 'detach' as const,
  }
  act(() => {
    expect(result.current.onApplyGrainMatchPreview(f.project, detach)).toBe(true)
  })
  expect(result.current.scene.grainMatches).toBeUndefined()
  expect(
    result.current.scene.parts
      .filter((p): p is BoardPart => p.kind === 'board' && matched.some((m) => m.id === p.id))
      .every((p) => p.grain === 'width' && !p.grainMatch),
  ).toBe(true)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(after)
})

it('saves and consumes project stock in atomic undo steps and rejects replayed previews', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const f = stockFixture(1),
    { result } = renderHook(() => useScene())
  f.plan.stocks = [stockOption({ quantity: 2 })]
  act(() => result.current.replaceScene(f.scene))
  const before = result.current.scene,
    p = previewStockPlan(before, f.project, f.scene.materials, f.plan)
  act(() => {
    expect(result.current.onApplyStockPlan(f.project, f.scene.materials, p, 'save')).toBe(true)
  })
  const saved = result.current.scene
  expect(saved.stockPlan).toEqual(f.plan)
  expect(result.current.undoLabel).toBe('Save stock settings')
  act(() => {
    expect(result.current.onApplyStockPlan(f.project, f.scene.materials, p, 'consume')).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(saved)
  const consume = previewStockPlan(saved, f.project, f.scene.materials, f.plan),
    remnant = consume.result!.remnants[0].id
  act(() => {
    expect(
      result.current.onApplyStockPlan(f.project, f.scene.materials, consume, 'consume', [remnant]),
    ).toBe(true)
  })
  const after = result.current.scene
  expect(after.stockPlan!.stocks[0].quantity).toBe(1)
  expect(after.stockPlan!.stocks[1].kind).toBe('offcut')
  expect(after.parts).toEqual(saved.parts)
  expect(result.current.undoLabel).toBe('Consume stock and save remnants')
  act(() => {
    expect(
      result.current.onApplyStockPlan(f.project, f.scene.materials, consume, 'consume', [remnant]),
    ).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(saved)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(after)
})

it('applies and disables sloped roofs in atomic history steps with stale replay protection', () => {
  mockBuildPart.mockResolvedValue({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  })
  const f = slopeFixture(),
    { result } = renderHook(() => useScene())
  act(() => result.current.replaceScene(f.scene))
  const before = result.current.scene,
    p = previewSlope(before, f.project, f.draft)
  act(() => {
    expect(result.current.onApplySlope(f.project, p)).toBe(true)
  })
  const after = result.current.scene
  expect(after.components.find((c) => c.kind === 'carcase')!.params.slopedTop).toBeDefined()
  expect(result.current.undoLabel).toBe('Apply sloped cabinet')
  act(() => {
    expect(result.current.onApplySlope(f.project, p)).toBe(false)
  })
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(before)
  act(() => result.current.redo())
  expect(result.current.scene).toEqual(after)
  const source = after.parts.find((p) => p.kind === 'board' && p.role === 'top') as BoardPart
  act(() => result.current.onDuplicate(source.id))
  const copy = result.current.scene.parts.find(
    (p) => !after.parts.some((a) => a.id === p.id),
  ) as BoardPart
  expect(copy.driven).toBe(false)
  expect(copy.role).toBeUndefined()
  expect(copy.cuts.every((c) => c.sourceComponentId === undefined)).toBe(true)
  expect(copy.cuts.filter((c) => c.kind === 'mitre')).toHaveLength(2)
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(after)
  const draft = defaultSlopeDraft(after, f.cabinetId)
  draft.enabled = false
  act(() => {
    expect(result.current.onApplySlope(f.project, previewSlope(after, f.project, draft))).toBe(true)
  })
  expect(
    result.current.scene.components.find((c) => c.kind === 'carcase')!.params.slopedTop,
  ).toBeUndefined()
  expect(result.current.undoLabel).toBe('Disable sloped cabinet')
  act(() => result.current.undo())
  expect(result.current.scene).toEqual(after)
})

describe('useScene — geometry engine failure', () => {
  const okBuild = {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  }
  beforeEach(() => {
    vi.clearAllMocks()
    mockBuildPart.mockResolvedValue(okBuild)
  })

  it('reports a failed start-up instead of staying silent, and recovers on retry', async () => {
    mockBuildPart.mockRejectedValueOnce(new Error('Failed to fetch'))
    const { result } = renderHook(() => useScene())
    await waitFor(() => expect(result.current.occtFailure).toBe('Failed to fetch'))
    expect(result.current.occtReady).toBe(false)

    act(() => result.current.retryOcct())
    expect(result.current.occtFailure).toBeNull()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    expect(result.current.occtFailure).toBeNull()
  })

  it('reports a first part build that fails, and rebuilds that part on retry', async () => {
    // The start-up call never settles, so only the part's own failure can be what reports it.
    mockBuildPart.mockReturnValueOnce(new Promise(() => {}))
    mockBuildPart.mockRejectedValue(new Error('WASM instantiate failed'))
    const { result } = renderSeeded()
    const id = result.current.scene.parts[0].id
    await waitFor(() => expect(result.current.occtFailure).toBe('WASM instantiate failed'))
    expect(result.current.errors.get(id)).toBe('WASM instantiate failed')
    expect(result.current.geometries.has(id)).toBe(false)

    mockBuildPart.mockResolvedValue(okBuild)
    act(() => result.current.retryOcct())
    await waitFor(() => expect(result.current.geometries.has(id)).toBe(true))
    expect(result.current.occtReady).toBe(true)
    expect(result.current.occtFailure).toBeNull()
    expect(result.current.errors.has(id)).toBe(false)
  })

  it('does not call a single part failure an engine failure once the engine has worked', async () => {
    const { result } = renderSeeded()
    await waitFor(() => expect(result.current.occtReady).toBe(true))
    // A second board has the same shape as the seeded one and would reuse its cached geometry
    // without a build. A cylinder is a distinct shape and really does reach the worker.
    mockBuildPart.mockRejectedValueOnce(new Error('cut is outside the board'))
    act(() => {
      result.current.onAdd('cylinder')
    })
    await waitFor(() => expect(result.current.errors.size).toBe(1))
    expect(result.current.occtFailure).toBeNull()
  })

  it('reports a worker that fails to load, which would otherwise hang its calls forever', async () => {
    // Neither resolves nor rejects, as a worker that never started would.
    mockBuildPart.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useScene())
    // Force a fresh worker so this test owns the instance whose onerror is set.
    act(() => result.current.retryOcct())
    const workers = vi.mocked(Worker).mock.instances as unknown as {
      onerror: (e: ErrorEvent) => void
    }[]
    const worker = workers.at(-1)!
    act(() => worker.onerror({ message: 'Failed to load module script' } as ErrorEvent))
    expect(result.current.occtFailure).toBe('Failed to load module script')
    expect(result.current.occtReady).toBe(false)
  })
})
