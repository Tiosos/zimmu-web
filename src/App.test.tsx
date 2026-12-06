import { slopeFixture } from './scene/__fixtures__/slope'
import { grainFixture } from './scene/__fixtures__/grainMatch'
import { motionScene as openingScene } from './scene/__fixtures__/motion'
import { useState } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, act, cleanup, screen, fireEvent, within, waitFor } from '@testing-library/react'
import App from './App'
import { PRESET_MATERIALS } from './scene/carcasePresets'
import { cabinet, partsOfBase600, partsOfCarcase } from './geom/__fixtures__/cabinetSheet'
import { legacyToSection } from './scene/migrateSections'
import { regenerateComponents } from './scene/regenerateComponents'
import { defaultInterior, seedInteriors } from './scene/sectionInterior'
import * as downloadModule from './ui/download'
import type { DrawingSheet } from './geom/drawing'
import { emptyRoomGeometry, type RoomGeometry } from './scene/projectStructure'
import type { Part, PartId, Selection } from './scene/types'
import type { ReleaseEntry, ReleaseIntegrity } from './scene/releases'
import { makeRelease } from './scene/__fixtures__/release'

const mockUndo = vi.fn()
const mockRedo = vi.fn()
const mockOnDuplicate = vi.fn()
const mockOnToggleVisible = vi.fn()
const mockOnRemove = vi.fn()
const mockOnSelect = vi.fn()

let mockSnapActive = false
let mockCutActive = false

vi.mock('./scene/useSnap', () => ({
  useSnap: () => ({
    snapActive: mockSnapActive,
    snapPhase: 'idle' as const,
    sourceFace: null,
    hoveredFace: null,
    activateSnap: vi.fn(),
    cancelSnap: vi.fn(),
    onFaceClick: vi.fn(),
    onFaceHover: vi.fn(),
  }),
}))

vi.mock('./scene/useAddCut', () => ({
  useAddCut: () => ({
    cutActive: mockCutActive,
    lastPlacedCutId: null,
    activateCut: vi.fn(),
    cancelCut: vi.fn(),
    onFaceClick: vi.fn(),
    onFaceHover: vi.fn(),
  }),
}))

const mockUseScene = vi.fn()

vi.mock('./scene/useScene', () => ({
  useScene: (...args: unknown[]) => mockUseScene(...args),
}))

function makeDefaultSceneReturn() {
  return {
    scene: { parts: [], materials: {}, hardware: [], joints: [], components: [] },
    geometries: new Map(),
    errors: new Map(),
    pendingIds: new Set(),
    selectedId: 'board_test',
    occtReady: true,
    nextLabel: 'Board 1',
    onAdd: vi.fn(),
    onRemove: mockOnRemove,
    onDuplicate: mockOnDuplicate,
    onToggleVisible: mockOnToggleVisible,
    onUpdate: vi.fn(),
    onUpdateCut: vi.fn(),
    onRemoveCut: vi.fn(),
    onLinkCuts: vi.fn(),
    onUnlinkCuts: vi.fn(),
    onSelect: vi.fn(),
    replaceScene: vi.fn(),
    exportStep: vi.fn(),
    onUpdateMaterial: vi.fn(),
    onUpdateHardware: vi.fn(),
    syncComponents: vi.fn(),
    onApplySlope: vi.fn(),
    onApplyStockPlan: vi.fn(),
    onApplyGrainMatchPreview: vi.fn(() => true),
    onApplyOpeningPreview: vi.fn(() => true),
    syncRoomInstallationSources: vi.fn(),
    onApplyInstallationPreview: vi.fn(),
    onApplyWallFillerPreview: vi.fn(),
    canUndo: true,
    canRedo: false,
    undoLabel: 'Add Board 1',
    redoLabel: null,
    undo: mockUndo,
    redo: mockRedo,
  }
}

const viewportSpy = vi.hoisted(() => ({
  motionCount: 0,
  previewOnly: false,
  fitRequest: 0,
  selectedIds: [] as readonly PartId[],
  gizmoTarget: null as { id: string; centre: { x: number; y: number; z: number } } | null,
}))

// Renders a marker rather than null: App shows and hides the viewport by toggling `display` on the
// wrapper it sits in, so a test asking whether the viewport is showing has to reach that wrapper,
// and the only handle on it is its child.
vi.mock('./render/viewport', () => ({
  Viewport: (props: {
    motionMatrices?: Map<string, Float64Array>
    previewOnly?: boolean
    fitRequest: number
    selectedIds: readonly PartId[]
    gizmoTarget: { id: string; centre: { x: number; y: number; z: number } } | null
  }) => {
    viewportSpy.motionCount = props.motionMatrices?.size ?? 0
    viewportSpy.previewOnly = !!props.previewOnly
    viewportSpy.fitRequest = props.fitRequest
    viewportSpy.selectedIds = props.selectedIds
    viewportSpy.gizmoTarget = props.gizmoTarget
    return <div data-testid="viewport" />
  },
}))

// The deck App builds, captured where it is handed over. The viewer's own behaviour has its own
// tests; what App alone decides is what goes into the deck.
const drawingsSpy = vi.hoisted(() => ({ sheets: [] as DrawingSheet[] }))

vi.mock('./ui/DrawingViewer', () => ({
  DrawingViewer: (props: { open: boolean; sheets: DrawingSheet[] }) => {
    if (props.open) drawingsSpy.sheets = props.sheets
    return null
  },
}))

const roomSpy = vi.hoisted(() => ({ geometry: undefined as RoomGeometry | undefined }))
const releaseSpy = vi.hoisted(() => ({
  releases: [] as ReleaseEntry[],
  integrity: [] as ReleaseIntegrity[] | null,
}))

vi.mock('./scene/useFile', () => ({
  FILE_FORMAT_VERSION: 43,
  useFile: () => ({
    fileReady: true,
    releases: releaseSpy.releases,
    releaseIntegrity: releaseSpy.integrity,
    fileName: null,
    projectName: 'Test',
    project: {
      id: 'project_test',
      areas: [
        {
          id: 'area_test',
          name: 'Area',
          rooms: [
            {
              id: 'room_test',
              name: 'Room',
              ...(roomSpy.geometry ? { geometry: roomSpy.geometry } : {}),
              items: [
                { id: 'item_test', name: 'Item', rootComponentIds: ['cmp_1'], rootPartIds: [] },
              ],
            },
          ],
        },
      ],
    },
    activeItemId: 'item_test',
    canUndoProject: false,
    canRedoProject: false,
    isDirty: false,
    fileError: null,
    newFile: vi.fn(),
    openFile: vi.fn(),
    saveFile: vi.fn(),
    saveAsFile: vi.fn(),
    setProjectName: vi.fn(),
    setProject: vi.fn(),
    setActiveItemId: vi.fn(),
    undoProject: vi.fn(),
    redoProject: vi.fn(),
  }),
}))

describe('App keyboard shortcuts', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    mockSnapActive = false
    mockCutActive = false
    mockUseScene.mockImplementation(makeDefaultSceneReturn)
  })

  it('Delete calls onRemove with the selected part id', async () => {
    render(<App />)
    await act(async () => {})
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    })
    expect(mockOnRemove).toHaveBeenCalledWith('board_test')
  })

  it('ignores Delete, H and Ctrl+D from a tree row that is focused but not selected', async () => {
    render(<App />)
    await act(async () => {})
    const row = document.createElement('div')
    row.setAttribute('role', 'treeitem')
    row.setAttribute('aria-selected', 'false')
    document.body.appendChild(row)
    const press = (init: KeyboardEventInit) =>
      act(() => {
        row.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }))
      })
    press({ key: 'Delete' })
    press({ key: 'h' })
    press({ key: 'd', ctrlKey: true })
    expect(mockOnRemove).not.toHaveBeenCalled()
    expect(mockOnToggleVisible).not.toHaveBeenCalled()
    expect(mockOnDuplicate).not.toHaveBeenCalled()
    row.setAttribute('aria-selected', 'true')
    press({ key: 'Delete' })
    expect(mockOnRemove).toHaveBeenCalledWith('board_test')
    row.remove()
  })

  it('Backspace calls onRemove with the selected part id', async () => {
    render(<App />)
    await act(async () => {})
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
    })
    expect(mockOnRemove).toHaveBeenCalledWith('board_test')
  })

  it('Delete does not call onRemove when snap mode is active', async () => {
    mockSnapActive = true
    render(<App />)
    await act(async () => {})
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    })
    expect(mockOnRemove).not.toHaveBeenCalled()
  })

  it('Delete does not call onRemove when cut mode is active', async () => {
    mockCutActive = true
    render(<App />)
    await act(async () => {})
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    })
    expect(mockOnRemove).not.toHaveBeenCalled()
  })

  it('Ctrl+Z calls undo()', async () => {
    render(<App />)
    await act(async () => {})
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))
    })
    expect(mockUndo).toHaveBeenCalledOnce()
  })

  it('Ctrl+Y calls redo() (Safari alias)', async () => {
    render(<App />)
    await act(async () => {})
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true }))
    })
    expect(mockRedo).toHaveBeenCalledOnce()
  })

  it('Ctrl+D calls onDuplicate with the selected part id', async () => {
    render(<App />)
    await act(async () => {})
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true }))
    })
    expect(mockOnDuplicate).toHaveBeenCalledWith('board_test')
  })

  it('H calls onToggleVisible with the selected part id', async () => {
    render(<App />)
    await act(async () => {})
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }))
    })
    expect(mockOnToggleVisible).toHaveBeenCalledWith('board_test')
  })

  it('H does not call onToggleVisible when snap mode is active', async () => {
    mockSnapActive = true
    render(<App />)
    await act(async () => {})
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }))
    })
    expect(mockOnToggleVisible).not.toHaveBeenCalled()
  })

  it('H does not call onToggleVisible when cut mode is active', async () => {
    mockCutActive = true
    render(<App />)
    await act(async () => {})
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }))
    })
    expect(mockOnToggleVisible).not.toHaveBeenCalled()
  })

  it('Home requests a camera fit', async () => {
    render(<App />)
    await act(async () => {})
    const before = viewportSpy.fitRequest
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    })
    expect(viewportSpy.fitRequest).toBe(before + 1)
  })

  it('Home inside a text input does not request a fit', async () => {
    render(<App />)
    await act(async () => {})
    const before = viewportSpy.fitRequest
    const input = document.createElement('input')
    document.body.appendChild(input)
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    })
    expect(viewportSpy.fitRequest).toBe(before)
    input.remove()
  })
})

describe('App BOM integration', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    mockSnapActive = false
    mockCutActive = false
  })

  it('adds a dowel and lists it in the Dowels BOM tab', async () => {
    // Stateful mock: onAdd('cylinder') pushes a dowel into scene.parts so the
    // BomModal sees it when it opens.
    mockUseScene.mockImplementation(() => {
      const [parts, setParts] = useState<Part[]>([])
      return {
        onApplySlope: vi.fn(),
        onApplyStockPlan: vi.fn(),
        onApplyGrainMatchPreview: vi.fn(() => true),
        onApplyOpeningPreview: vi.fn(() => true),
        syncRoomInstallationSources: vi.fn(),
        onApplyInstallationPreview: vi.fn(),
        onApplyWallFillerPreview: vi.fn(),
        scene: { parts, materials: {}, hardware: [], joints: [], components: [] },
        geometries: new Map(),
        errors: new Map(),
        pendingIds: new Set(),
        selectedId: null,
        occtReady: true,
        nextLabel: 'Board 1',
        onAdd: (kind: 'board' | 'cylinder') => {
          if (kind === 'cylinder') {
            setParts((prev) => [
              ...prev,
              {
                kind: 'cylinder' as const,
                id: 'dowel_test_1',
                label: 'Dowel 1',
                diameter: 8,
                length: 100,
                material: '',
                color: '#888888',
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                rotationOrder: 'XYZ' as const,
                cuts: [],
                visible: true,
                parentId: null,
                driven: false,
              },
            ])
          }
        },
        onRemove: vi.fn(),
        onDuplicate: vi.fn(),
        onToggleVisible: vi.fn(),
        onUpdate: vi.fn(),
        onUpdateCut: vi.fn(),
        onRemoveCut: vi.fn(),
        onLinkCuts: vi.fn(),
        onUnlinkCuts: vi.fn(),
        onSelect: vi.fn(),
        replaceScene: vi.fn(),
        exportStep: vi.fn(),
        onUpdateMaterial: vi.fn(),
        onUpdateHardware: vi.fn(),
        canUndo: false,
        canRedo: false,
        undoLabel: null,
        redoLabel: null,
        undo: vi.fn(),
        redo: vi.fn(),
      }
    })

    render(<App />)
    await act(async () => {})

    // Add a dowel via the sidebar button
    fireEvent.click(screen.getByText('+ Dowel'))

    // Open the BOM modal via Ctrl+Shift+E
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'E', shiftKey: true, ctrlKey: true, bubbles: true }),
      )
    })

    // Switch to the Dowels tab
    fireEvent.click(await screen.findByRole('tab', { name: 'Dowels' }))

    // Scope assertions to the BOM panel to prove the Dowels tab actually rendered DowelList
    const bomPanel = screen.getByTestId('bom-panel')
    // "Diameter (mm)" is rendered only by DowelList, proving the Dowels tab is active
    expect(within(bomPanel).getByText('Diameter (mm)')).toBeTruthy()
    // The dowel itself appears inside the BOM panel (not just the sidebar)
    expect(within(bomPanel).getByText('Dowel 1')).toBeTruthy()
  })
})

// Neither half of this rule is visible at the CabinetEditor level — the editor is handed a cabinet,
// it does not decide which one. App decides, and App is also the only place that knows the viewport
// is hidden rather than unmounted, so only a test that renders App can see either. The same is
// true of what the selection reaches: the sidebar's own tests pin its derivation, but only App
// shows the selection actually arriving there.
describe('the open cabinet', () => {
  const inside = partsOfBase600()
  const loose: Part = {
    kind: 'board',
    id: 'board_loose',
    label: 'Loose',
    length: 300,
    width: 100,
    thickness: 18,
    grain: 'length',
    material: '',
    color: '#888888',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    rotationOrder: 'XYZ',
    cuts: [],
    visible: true,
    parentId: null,
    driven: false,
  }
  const full = {
    parts: [...inside, loose],
    materials: PRESET_MATERIALS,
    hardware: [],
    joints: [],
    components: [cabinet],
  }

  // One divider makes two bays; two adjustable shelves give each bay more than one part of its own.
  const TWO_BAY_SECTION = seedInteriors(legacyToSection([0.5], 0, 600, 18), defaultInterior(2))
  const TWO_BAY_CABINET = { ...cabinet, params: { ...cabinet.params, section: TWO_BAY_SECTION } }
  const TWO_BAY_PARTS = partsOfCarcase(TWO_BAY_CABINET.params)
  const BAYS =
    TWO_BAY_SECTION.content.kind === 'split'
      ? TWO_BAY_SECTION.content.children.map((c) => c.id)
      : []

  let mockScene: typeof full = full
  let mockSelection: Selection | null = null

  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    mockSnapActive = false
    mockCutActive = false
    mockScene = full
    mockSelection = null
    // The spy holds the last render's props, and `[]` is also its resting value — so a test
    // asserting emptiness would pass on a stale reading from the test before it.
    viewportSpy.selectedIds = []
    mockUseScene.mockImplementation(() => ({
      ...makeDefaultSceneReturn(),
      scene: mockScene,
      selection: mockSelection,
      selectedId: mockSelection?.kind === 'part' ? mockSelection.id : null,
      onSelect: mockOnSelect,
      parameterFor: () => null,
      onDetachPart: vi.fn(),
      onUpdateComponent: vi.fn(),
      onAddComponent: vi.fn(),
      onAddCarcase: vi.fn(),
      onAddMitre: vi.fn(),
      onAddJoint: vi.fn(),
      onAddHalfLap: vi.fn(),
      onAddMortiseTenon: vi.fn(),
      onAddFingerJoint: vi.fn(),
      onAddTongueGroove: vi.fn(),
      onUpdateJoint: vi.fn(),
      onRemoveJoint: vi.fn(),
    }))
  })

  // App is the only place carcaseHardware is called, and it hands the result to BomModal as a
  // prop. tsc proves the shape and nothing else — passing `[]`, or forgetting the scene changed,
  // typechecks perfectly and shows an empty Hardware tab. Only a test that renders App sees it.
  //
  // The scene is built through `regenerateComponents` rather than from `partsOfBase600`: that
  // fixture carries boards with no cuts, and hardware is counted off cuts, so it would prove
  // nothing but that an empty list renders empty.
  it('lists the hardware the open cabinet generated in the Hardware BOM tab', async () => {
    mockScene = regenerateComponents({
      parts: [],
      materials: { ...PRESET_MATERIALS },
      hardware: [],
      joints: [],
      components: [cabinet],
    }) as typeof full
    render(<App />)
    await act(async () => {})

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'E', shiftKey: true, ctrlKey: true, bubbles: true }),
      )
    })
    fireEvent.click(await screen.findByRole('tab', { name: 'Hardware' }))

    const bomPanel = screen.getByTestId('bom-panel')
    expect(within(bomPanel).getByText('Generated by the cabinets')).toBeTruthy()
    // A catalogue name, not just the cabinet's label: the label also appears on the Boards tab's
    // rows, so it would not prove the hardware pass ran.
    expect(within(bomPanel).getByText('110° hinge c/w plate')).toBeTruthy()
    expect(within(bomPanel).getAllByText(cabinet.label).length).toBeGreaterThan(0)
  })

  // The viewport's wrapper is what App toggles `display` on, and the marker the mock leaves behind
  // is the only handle on it.
  const viewportShowing = () =>
    screen.getByTestId('viewport').parentElement!.style.display !== 'none'
  // '3D' is a tab no other pane offers, so its presence is the editor's.
  const editorOpen = () => screen.queryByRole('tab', { name: '3D' }) !== null

  const mount = async () => {
    const { rerender } = render(<App />)
    await act(async () => {})
    return async (s: Selection | null) => {
      mockSelection = s
      await act(async () => {
        rerender(<App />)
      })
    }
  }

  // The regression the draft's ancestry rule would have introduced: selecting a part made
  // selectedCarcase non-null, and App shows the viewport only while that is null or the tab is 3D,
  // so a click in the 3D viewport replaced the viewport with the Section elevation.
  it('keeps the viewport when a part is selected and no cabinet is open', async () => {
    mockSelection = { kind: 'part', id: inside[0].id }
    render(<App />)
    await act(async () => {})
    expect(editorOpen()).toBe(false)
    expect(viewportShowing()).toBe(true)
  })

  // The plan view spans the active room, so it cannot live in CabinetEditor. It replaces the viewport
  // VISUALLY only: viewport.tsx builds its renderer, camera and every mesh in a mount-once effect,
  // so swapping it out of the tree would tear all of that down on each toggle.
  it('shows the plan view without unmounting the viewport', async () => {
    render(<App />)
    await act(async () => {})
    expect(viewportShowing()).toBe(true)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
    })
    expect(screen.getByRole('img', { name: 'Plan view' })).toBeTruthy()
    expect(screen.getByTestId('viewport')).toBeTruthy()
    expect(viewportShowing()).toBe(false)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '3D' }))
    })
    expect(viewportShowing()).toBe(true)
    expect(screen.queryByRole('img', { name: 'Plan view' })).toBeNull()
  })

  // A gizmo edits a placement, and only a carcase has one. Reusing `selectedCarcase` keeps one
  // answer to "which cabinet is being worked on" rather than adding a second.
  it('gives the gizmo the selected cabinet and nothing else', async () => {
    const select = await mount()
    await select({ kind: 'component', id: cabinet.id })
    expect(viewportSpy.gizmoTarget?.id).toBe(cabinet.id)
    // A cabinet closes when the selection moves OUTSIDE it, not when the selection clears — an
    // open cabinet deliberately stays open otherwise. Measured: clearing the selection left the
    // gizmo attached, which is the documented rule rather than a defect.
    await select({ kind: 'part', id: loose.id })
    expect(viewportSpy.gizmoTarget).toBeNull()
  })

  it('puts the gizmo on the cabinet box rather than at its origin', async () => {
    const select = await mount()
    await select({ kind: 'component', id: cabinet.id })
    const centre = viewportSpy.gizmoTarget?.centre
    expect(centre).toBeDefined()
    if (centre === undefined) return
    // The cabinet sits at the origin, so a centre equal to it would mean the corner was used.
    expect(centre.z).toBeGreaterThan(0)
  })

  it('keeps an open cabinet open when a part inside it is selected', async () => {
    const select = await mount()
    await select({ kind: 'component', id: cabinet.id })
    expect(editorOpen()).toBe(true)
    await select({ kind: 'part', id: inside[0].id })
    expect(editorOpen()).toBe(true)
  })

  it('closes the cabinet when the selection moves outside it', async () => {
    const select = await mount()
    await select({ kind: 'component', id: cabinet.id })
    expect(editorOpen()).toBe(true)
    await select({ kind: 'part', id: loose.id })
    expect(editorOpen()).toBe(false)
    expect(viewportShowing()).toBe(true)
  })

  // Nothing selected is not a selection outside the cabinet: clicking empty space deselects, and
  // being thrown out of the editor by a stray click is not what "stays open" means.
  it('leaves an open cabinet open when the selection is cleared', async () => {
    const select = await mount()
    await select({ kind: 'component', id: cabinet.id })
    await select(null)
    expect(editorOpen()).toBe(true)
  })

  // The deck is built here, not in the viewer, so only App can put a cabinet in it: without the
  // third argument every carcase is drawn as loose boards and nothing says how they go together.
  // Asserted on the sheets App hands over rather than on what the viewer draws with them — the
  // viewer's own label is its test, and happy-dom does not parse the SVG it injects.
  it('puts an assembly sheet for each carcase in the drawings deck', async () => {
    render(<App />)
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'File ▾' }))
    fireEvent.click(screen.getByRole('button', { name: '2D Drawings…' }))
    await waitFor(() => expect(drawingsSpy.sheets.length).toBeGreaterThan(0))

    const assemblies = drawingsSpy.sheets.filter((s) => s.kind === 'assembly')
    expect(assemblies).toHaveLength(1)
    const sheet = assemblies[0]
    if (sheet.kind !== 'assembly') throw new Error('unreachable')
    expect(sheet.cabinetLabel).toBe('Base 600')
    // The cabinet's own parts, not none and not the loose board outside it. Front is the view that
    // culls nothing, so it carries one entry per part the cabinet holds.
    const front = sheet.views.find((v) => v.label === 'Front')!
    expect(front.parts).toHaveLength(inside.length)
  })

  it('puts an elevation sheet for each room wall with a site length in the drawings deck', async () => {
    roomSpy.geometry = {
      ...emptyRoomGeometry(),
      walls: [
        {
          id: 'w',
          name: 'North',
          start: { x: 0, y: 0 },
          end: { x: 3000, y: 0 },
          measuredLength: {
            value: 3000,
            uncertainty: 5,
            source: 'Laser',
            recordedAt: '2026-09-30',
          },
        },
      ],
    }
    try {
      render(<App />)
      await act(async () => {})
      fireEvent.click(screen.getByRole('button', { name: 'File ▾' }))
      fireEvent.click(screen.getByRole('button', { name: '2D Drawings…' }))
      await waitFor(() => expect(drawingsSpy.sheets.length).toBeGreaterThan(0))
      const elevations = drawingsSpy.sheets.filter((s) => s.kind === 'elevation')
      expect(elevations).toHaveLength(1)
      if (elevations[0].kind !== 'elevation') throw new Error('unreachable')
      expect(elevations[0]).toMatchObject({ roomName: 'Room', wallName: 'North' })
    } finally {
      roomSpy.geometry = undefined
    }
  })

  // The tab's own export is the deck's other half, and the file it writes is named after the
  // project — which only App knows. `useFile` is mocked with projectName 'Test'.
  it('names a file exported from a projection tab after the project', async () => {
    const spy = vi.spyOn(downloadModule, 'downloadBlob').mockImplementation(() => {})
    const select = await mount()
    await select({ kind: 'component', id: cabinet.id })
    fireEvent.click(screen.getByRole('tab', { name: 'Front' }))
    fireEvent.click(screen.getByRole('button', { name: 'SVG' }))
    expect(spy).toHaveBeenCalledWith(
      expect.any(String),
      'test-base-600-assembly.svg',
      'image/svg+xml',
    )
  })

  // The open cabinet is remembered by id, so it can name one the scene has since dropped. It is
  // resolved against the scene on every render for exactly this reason.
  it('closes a cabinet the scene no longer holds', async () => {
    const select = await mount()
    await select({ kind: 'component', id: cabinet.id })
    expect(editorOpen()).toBe(true)
    mockScene = { ...full, parts: [loose], components: [] }
    await select(null)
    expect(editorOpen()).toBe(false)
    expect(viewportShowing()).toBe(true)
  })

  // The regression this guards: with sectionPick alive, the tree and the elevation could hold
  // different opinions about which opening is picked. There is now one place to look.
  it('keeps one selection: picking a section is the selection, not a second piece of state', async () => {
    mockSelection = {
      kind: 'section',
      cabinetId: cabinet.id,
      sectionId: cabinet.params.section.id,
    }
    render(<App />)
    await act(async () => {})
    // The cabinet stays open: a section selection names its own cabinet.
    expect(editorOpen()).toBe(true)
    // And the section tab reads that same selection: the toolbar offers what can be done to it.
    expect(screen.getByRole('button', { name: 'Split across' })).toBeTruthy()
  })

  // The guard's whole reachable domain: the cabinet on screen is derived from the pick, so a
  // resolvable `cabinetId` always matches and only an unresolvable one is rejected. That is not
  // inert — two cabinets built from one preset share the ids in their section trees, so a stale
  // pick can name a live opening in the cabinet that is open, and the guard is the only thing
  // standing between that and editing the wrong bay.
  it('ignores a section selection whose cabinet the scene no longer holds', async () => {
    const select = await mount()
    const sectionId = cabinet.params.section.id
    await select({ kind: 'section', cabinetId: cabinet.id, sectionId })
    expect(screen.getByRole('button', { name: 'Split across' })).toBeTruthy()

    // The same section id under a cabinet that is not the open one. The editor stays open on the
    // cabinet it was open on — so the toolbar is on screen to be asked — and holds no pick.
    await select({ kind: 'section', cabinetId: 'cmp_elsewhere', sectionId })
    expect(editorOpen()).toBe(true)
    expect(screen.queryByRole('button', { name: 'Split across' })).toBeNull()
    // The 3D highlight reads that same guarded pick, so the rejected selection lights up nothing
    // rather than the same-numbered opening of whichever cabinet is open.
    expect(viewportSpy.selectedIds).toEqual([])
  })

  // Sidebar's own tests pin the derivation; this is the assembled app moving from the cabinet to
  // one of its openings on the selection App actually hands the sidebar, with the panel holding
  // that opening's controls still on screen after. `Dividers` is a CarcasePanel field and nothing
  // else App renders has one.
  it('keeps the sidebar carcase panel on screen when an opening is selected', async () => {
    const select = await mount()
    await select({ kind: 'component', id: cabinet.id })
    expect(screen.getByLabelText('Dividers')).toBeTruthy()
    await select({ kind: 'section', cabinetId: cabinet.id, sectionId: cabinet.params.section.id })
    expect(screen.getByLabelText('Dividers')).toBeTruthy()
    // And it is *that opening's* panel: `Shelves` renders only once an opening resolves, so it is
    // correctly absent under the component selection above.
    expect(screen.getByLabelText('Shelves')).toBeTruthy()
  })

  // Two bays, two shelves each. Base 600 resolves to one opening, and against one opening "the
  // selected opening's parts" and "every opening's parts" are the same set — so a highlight that
  // ignored the pick entirely would pass.
  //
  // What is pinned here is the prop App hands the viewport. The colour the viewport paints with it
  // is covered by no test in this suite: happy-dom has no WebGL, so nothing here renders a mesh.
  it('highlights every part of the selected opening and nothing else', async () => {
    const select = await mount()
    mockScene = { ...full, parts: TWO_BAY_PARTS, components: [TWO_BAY_CABINET] }
    // The SECOND bay, so that find-by-id and take-the-first disagree. `sectionOpenings` returns
    // openings in geometric order, so selecting BAYS[0] would let a `sections[0]` fallback pass —
    // and that fallback is a bug this codebase has already shipped once, silently shelving the
    // wrong bay.
    await select({ kind: 'section', cabinetId: TWO_BAY_CABINET.id, sectionId: BAYS[1] })
    // Both of that bay's shelves, and none of the other bay's. The divider between them belongs to
    // the cabinet rather than to either bay, as do the shell panels and the toe kick.
    const owned = TWO_BAY_PARTS.filter((p) => p.role?.startsWith(`adj-shelf-${BAYS[1]}-`))
    expect(owned).toHaveLength(2)
    expect([...viewportSpy.selectedIds].sort()).toEqual(owned.map((p) => p.id).sort())
  })

  // The chain that resolves an opening's parts throws on a material that states no thickness, so a
  // cabinet the scene cannot build has to highlight nothing rather than take the app down. A width
  // too small for its own panels would not do: that is a validation error the arithmetic below it
  // propagates happily, so it would survive the guard being deleted.
  it('highlights nothing for a cabinet the scene cannot build', async () => {
    const select = await mount()
    mockScene = {
      ...full,
      components: [{ ...cabinet, params: { ...cabinet.params, carcaseMaterial: 'Unobtanium' } }],
    }
    await select({ kind: 'section', cabinetId: cabinet.id, sectionId: cabinet.params.section.id })
    expect(viewportSpy.selectedIds).toEqual([])
  })

  // `null` would leave the editor open too, so what this pins is the selection, not the editor.
  it('writes an elevation pick into the selection, and deselects to the cabinet', async () => {
    const select = await mount()
    await select({ kind: 'component', id: cabinet.id })
    const sectionId = cabinet.params.section.id
    fireEvent.click(screen.getByTestId(`section-cell-${sectionId}`))
    expect(mockOnSelect).toHaveBeenCalledWith({ kind: 'section', cabinetId: cabinet.id, sectionId })
    fireEvent.click(screen.getByTestId('section-elevation-background'))
    expect(mockOnSelect).toHaveBeenLastCalledWith({ kind: 'component', id: cabinet.id })
  })
})

// The comparison dialog holds a review draft, so App must not unmount it while the release it
// compares is still in the file and merely being re-verified. Whether an unmount keeps the draft is
// the dialog's own test (ReleaseSourceComparison.autosave.test.tsx).
const comparisonSpy = vi.hoisted(() => ({ mounts: 0, unmounts: 0 }))
vi.mock('./ui/ReleaseStatus', () => ({
  ReleaseStatus: (props: { onReview?: () => void }) => (
    <button onClick={props.onReview}>Review releases</button>
  ),
}))
vi.mock('./ui/ProductionPacketVerifier', () => ({
  ProductionPacketVerifier: (props: {
    recording?: { releases: readonly ReleaseEntry[]; onCompare: (release: ReleaseEntry) => void }
  }) => (
    <button onClick={() => props.recording!.onCompare(props.recording!.releases[0])}>
      Compare first release
    </button>
  ),
}))
vi.mock('./ui/ReleaseSourceComparison', async () => {
  const { useEffect } = await import('react')
  return {
    ReleaseSourceComparison: () => {
      useEffect(() => {
        comparisonSpy.mounts += 1
        return () => {
          comparisonSpy.unmounts += 1
        }
      }, [])
      return <div data-testid="release-comparison" />
    },
  }
})

describe('the release comparison', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    mockUseScene.mockImplementation(makeDefaultSceneReturn)
    comparisonSpy.mounts = 0
    comparisonSpy.unmounts = 0
  })

  async function compare() {
    const release = await makeRelease()
    releaseSpy.releases = [release]
    releaseSpy.integrity = ['ok']
    const view = render(<App />)
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'Review releases' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Compare first release' }))
    expect(await screen.findByTestId('release-comparison')).toBeTruthy()
    const update = async (releases: ReleaseEntry[], integrity: ReleaseIntegrity[] | null) => {
      releaseSpy.releases = releases
      releaseSpy.integrity = integrity
      view.rerender(<App />)
      await act(async () => {})
    }
    return { release, update }
  }

  it('stays mounted while the release list is re-verified', async () => {
    const { release, update } = await compare()
    const recorded = await makeRelease({ id: 'release_newer', revision: 2 })
    await update([release, recorded], null)
    expect(screen.getByTestId('release-comparison')).toBeTruthy()
    await update([release, recorded], ['ok', 'ok'])
    expect(comparisonSpy).toEqual({ mounts: 1, unmounts: 0 })
  })

  it('stays mounted when a reloaded file holds the same release as a new object', async () => {
    const { release, update } = await compare()
    await update([structuredClone(release)], null)
    await update([structuredClone(release)], ['ok'])
    expect(screen.getByTestId('release-comparison')).toBeTruthy()
    expect(comparisonSpy).toEqual({ mounts: 1, unmounts: 0 })
  })

  it('closes when the release leaves the file, and stays closed when it returns', async () => {
    const { release, update } = await compare()
    await update([], [])
    expect(screen.queryByTestId('release-comparison')).toBeNull()
    expect(comparisonSpy.unmounts).toBe(1)
    await update([release], ['ok'])
    expect(screen.queryByTestId('release-comparison')).toBeNull()
  })

  it('closes when the same id arrives with other content or fails verification', async () => {
    const { release, update } = await compare()
    await update([{ ...release, sourceSha256: 'b'.repeat(64) }], null)
    expect(screen.queryByTestId('release-comparison')).toBeNull()
    cleanup()
    const reopened = await compare()
    await reopened.update([release], ['corrupted'])
    expect(screen.queryByTestId('release-comparison')).toBeNull()
  })
})

it('previews opening poses through viewport overrides and clears them on Escape', async () => {
  cleanup()
  vi.clearAllMocks()
  mockSnapActive = false
  mockCutActive = false
  const scene = openingScene()
  mockUseScene.mockImplementation(() => ({ ...makeDefaultSceneReturn(), scene }))
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'File ▾' }))
  fireEvent.click(screen.getByRole('button', { name: 'Door & Drawer Motion…' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Select supported fronts' }))
  fireEvent.click(screen.getByRole('button', { name: 'Open selected' }))
  expect(viewportSpy.previewOnly).toBe(true)
  expect(viewportSpy.motionCount).toBe(1)
  fireEvent.keyDown(window, { key: 'Delete' })
  expect(mockOnRemove).not.toHaveBeenCalled()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(viewportSpy.previewOnly).toBe(false)
  expect(viewportSpy.motionCount).toBe(0)
  expect(
    screen.queryByRole('complementary', { name: 'Door and drawer motion workspace' }),
  ).toBeNull()
  cleanup()
})

it('opens grain matching from File and closes it with Escape without changing geometry', async () => {
  cleanup()
  vi.clearAllMocks()
  mockSnapActive = false
  mockCutActive = false
  const f = grainFixture()
  mockUseScene.mockImplementation(() => ({ ...makeDefaultSceneReturn(), scene: f.scene }))
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'File ▾' }))
  fireEvent.click(screen.getByRole('button', { name: 'Front Grain Matching…' }))
  expect(
    await screen.findByRole('complementary', { name: 'Front grain matching workspace' }),
  ).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Add visible fronts' }))
  fireEvent.click(screen.getByRole('button', { name: 'Preview grain matching' }))
  expect(screen.queryByRole('img', { name: 'Cutting blank grain matching preview' })).not.toBeNull()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByRole('complementary', { name: 'Front grain matching workspace' })).toBeNull()
  cleanup()
})

it('opens the stock workspace from File and closes it with Escape', async () => {
  cleanup()
  vi.clearAllMocks()
  mockSnapActive = false
  mockCutActive = false
  mockUseScene.mockImplementation(() => makeDefaultSceneReturn())
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'File ▾' }))
  fireEvent.click(screen.getByRole('button', { name: 'Stock Optimisation…' }))
  expect(
    await screen.findByRole('complementary', { name: 'Stock optimisation workspace' }),
  ).toBeTruthy()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByRole('complementary', { name: 'Stock optimisation workspace' })).toBeNull()
  cleanup()
})

it('opens the sloped cabinet workspace from File and closes it with Escape', async () => {
  cleanup()
  vi.clearAllMocks()
  mockSnapActive = false
  mockCutActive = false
  const f = slopeFixture()
  mockUseScene.mockImplementation(() => ({ ...makeDefaultSceneReturn(), scene: f.scene }))
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'File ▾' }))
  fireEvent.click(screen.getByRole('button', { name: 'Sloped-Top Cabinets…' }))
  expect(
    await screen.findByRole('complementary', { name: 'Sloped top cabinet workspace' }),
  ).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Enable sloped top'))
  fireEvent.click(screen.getByRole('button', { name: 'Preview sloped cabinet' }))
  expect(
    screen.queryByRole('img', { name: 'Sloped cabinet generated panel projection' }),
  ).not.toBeNull()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByRole('complementary', { name: 'Sloped top cabinet workspace' })).toBeNull()
  cleanup()
})
