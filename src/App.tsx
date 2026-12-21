import type { OpeningTransient } from './ui/OpeningMotionWorkspace'
import { openingSignature } from './scene/openingMotion'
import { Suspense, useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { useScene } from './scene/useScene'
import { FILE_FORMAT_VERSION, useFile } from './scene/useFile'
import { useInteractionMode } from './scene/useInteractionMode'
import { drawingDeckInputs } from './ui/drawingDeckInputs'
import { useJointSuggestions } from './ui/useJointSuggestions'
import { ancestorsOf, componentsById, descendantIds, isNodeVisible } from './scene/componentTree'
import { carcaseOpenings } from './scene/carcaseOpenings'
import { Viewport } from './render/viewport'
import { Sidebar } from './ui/sidebar'
import { CabinetEditor, type CabinetTab } from './ui/CabinetEditor'
import { FileMenu } from './ui/FileMenu'
import { PerspectiveSwitcher, type Perspective } from './ui/PerspectiveSwitcher'
import { ModelingToolbar } from './ui/ModelingToolbar'
import { WorkbenchStatusBar } from './ui/WorkbenchStatusBar'
import { ProjectRoomWorkspace } from './ui/ProjectRoomWorkspace'
import { CabinetEditorWorkspace } from './ui/CabinetEditorWorkspace'
import {
  reviewCabinetSetup,
  setupTargetExists,
  type SetupEditor,
  type SetupTargetSelection,
} from './scene/cabinetSetupReview'
import { reviewRunSetup } from './scene/runSetupReview'
import { runsOf } from './scene/runs'
import { ViewportModesNav, ViewportModesOverlay, ViewportModesPanel } from './ui/ViewportModes'
import { MODES } from './ui/viewportModeData'
import { ManufacturingWorkspace } from './ui/ManufacturingWorkspace'
import { ReleaseStatus } from './ui/ReleaseStatus'
import { deriveWorkflowStatuses, isReadable, type ProductionRelease } from './scene/releases'
import { PlanView } from './ui/PlanView'
import { anchorForDrop } from './scene/dragAnchor'
import { turnedInPlace } from './scene/turnCabinet'
import { cornerWarnings } from './scene/blindCorner'
import { dropForCentre, gizmoCentreOf } from './scene/moveGizmo'
import { useMaterialLibrary } from './scene/useMaterialLibrary'
import { useHardwareLibrary } from './scene/useHardwareLibrary'
import { carcaseHardware } from './scene/carcaseHardware'
import { useNest } from './scene/useNest'
import { buildBinaryStl } from './geom/stl'
import { downloadBlob } from './ui/download'
import { buildDrawingSheets } from './geom/drawing'
import type { DrawingSheet } from './geom/drawing'
import { buildProductionPacket, productionPacketFilename } from './ui/buildProductionPacket'
import { captureProductionSource, type ProductionPacketInput } from './ui/captureProductionSource'
import { ProjectPanel } from './ui/ProjectPanel'
import { wallPlacementPose } from './scene/roomGeometry'
import { buildShelfInstallationSheets } from './geom/shelfInstallation'
import { effectiveMaterialsOf } from './scene/effectiveMaterials'
import type {
  CameraState,
  CarcaseComponent,
  ComponentId,
  PartId,
  SectionId,
  Selection,
  Vec3,
} from './scene/types'
import { lazyNamed } from './lib/lazyNamed'
import { hasOpenDialog } from './lib/a11y'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { PanelFallback, ShellFallback } from './ui/ErrorFallbacks'

const SlopedTopWorkspace = lazyNamed(() => import('./ui/SlopedTopWorkspace'), 'SlopedTopWorkspace')
const StockWorkspace = lazyNamed(() => import('./ui/StockWorkspace'), 'StockWorkspace')
const GrainMatchWorkspace = lazyNamed(
  () => import('./ui/GrainMatchWorkspace'),
  'GrainMatchWorkspace',
)
const OpeningMotionWorkspace = lazyNamed(
  () => import('./ui/OpeningMotionWorkspace'),
  'OpeningMotionWorkspace',
)
const CatalogueImport = lazyNamed(() => import('./ui/CatalogueImport'), 'CatalogueImport')
const ReleaseSourceComparison = lazyNamed(
  () => import('./ui/ReleaseSourceComparison'),
  'ReleaseSourceComparison',
)
const BomModal = lazyNamed(() => import('./ui/BomModal'), 'BomModal')
const ManufacturingReadiness = lazyNamed(
  () => import('./ui/ManufacturingReadiness'),
  'ManufacturingReadiness',
)
const ProductionPacketVerifier = lazyNamed(
  () => import('./ui/ProductionPacketVerifier'),
  'ProductionPacketVerifier',
)
const ProductionPacketComparison = lazyNamed(
  () => import('./ui/ProductionPacketComparison'),
  'ProductionPacketComparison',
)
const DrawingViewer = lazyNamed(() => import('./ui/DrawingViewer'), 'DrawingViewer')

const supported = 'showOpenFilePicker' in window

// Concept A deep links (ui-redesign/a-workbench.html): #view=workspace|cabinet|modes|manufacture|project.
const HASH_PERSPECTIVES: Record<string, Perspective> = {
  workspace: 'workbench',
  cabinet: 'cabinet',
  modes: 'modes',
  manufacture: 'manufacture',
  project: 'project',
}
function perspectiveFromLocation(): Perspective | null {
  const query = window.location.hash.replace(/^#/, '')
  const params = new URLSearchParams(query)
  const view = params.get('view') ?? new URLSearchParams(window.location.search).get('view')
  return view === null ? null : (HASH_PERSPECTIVES[view] ?? null)
}

function App() {
  const [comparisonRelease, setComparisonRelease] = useState<ProductionRelease | null>(null)
  const [importCatalogue, setImportCatalogue] = useState(false)
  const {
    scene,
    replaceScene,
    geometries,
    errors,
    pendingIds,
    selectedId,
    selection,
    occtReady,
    occtFailure,
    retryOcct,
    nextLabel,
    onAdd,
    onAddComponent,
    onAddCarcase,
    onInstallCatalogue,
    onApplyRulePreview,
    onApplyMotionPreview,
    onApplyPullPreview,
    onApplyFrontsPreview,
    onApplyFinishingPreview,
    onApplySlope,
    onApplyStockPlan,
    onApplyGrainMatchPreview,
    onApplyOpeningPreview,
    syncRoomInstallationSources,
    onApplyInstallationPreview,
    onApplyWallFillerPreview,
    onApplyCornerPreview,
    onApplyRunWorktopPreview,
    onApplyWorktopMachiningPreview,
    onApplyLayoutPreview,
    onApplyAppliancePreview,
    onApplyServicePreview,
    onApplyMaterialsPreview,
    onApplyInteriorsPreview,
    onApplyRunFitPreview,
    onApplyPlacementPreview,
    parameterFor,
    onDetachPart,
    onRemove,
    onDuplicate,
    onUpdate,
    onUpdateCut,
    onAddMitre,
    onRemoveCut,
    onLinkCuts,
    onUnlinkCuts,
    onAddJoint,
    onAddHalfLap,
    onAddMortiseTenon,
    onAddFingerJoint,
    onAddTongueGroove,
    onUpdateJoint,
    onRemoveJoint,
    onSelect,
    onToggleVisible,
    onUpdateComponent,
    syncComponents,
    onSetFrame,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    undo,
    redo,
    exportStep,
    onUpdateMaterial,
    onUpdateHardware,
  } = useScene()

  const componentMap = useMemo(() => componentsById(scene.components), [scene.components])

  // Derived here rather than in the sidebar, which is where it used to live: with the editor in the
  // main pane two panes need the answer, and deriving it twice is how they come to disagree about
  // which cabinet is open.
  //
  // "Stays open" is a fact about the *previous* answer, so this is a small state machine rather
  // than a pure derivation. Selecting a part used to null it, which unmounted the editor and
  // revealed the viewport — so clicking a part in a projection destroyed the surface it was
  // clicked in.
  //
  // Deliberately NOT "the cabinet containing the selection". That opens a cabinet on any part
  // click, and the viewport shows only while this is null or the tab is 3D — so clicking a part in
  // the viewport would swap the viewport out for the Section elevation, and `cabinetParts` would
  // silently filter 3D down to one cabinet. Keeping an open cabinet open is the whole requirement.
  const [openCabinetId, setOpenCabinetId] = useState<ComponentId | null>(null)

  const selectedCarcase = useMemo(() => {
    const carcaseAt = (id: ComponentId | null): CarcaseComponent | null => {
      const c = id === null ? undefined : scene.components.find((x) => x.id === id)
      return c?.kind === 'carcase' ? c : null
    }
    // Selecting a cabinet outright opens it, and closes whatever was open before.
    if (selection?.kind === 'component') {
      const picked = carcaseAt(selection.id)
      if (picked !== null) return picked
    }
    // A section selection carries the cabinet it was made in, so picking an opening opens — and
    // keeps open — that cabinet rather than whichever one happened to be open before.
    if (selection?.kind === 'section') {
      const picked = carcaseAt(selection.cabinetId)
      if (picked !== null) return picked
    }
    // Otherwise the open one stays open, but only while the selection lies inside it. A cabinet
    // deleted from the scene resolves to null here, so the editor cannot outlive it.
    const open = carcaseAt(openCabinetId)
    if (open === null) return null
    // Nothing selected is not a selection *outside* the cabinet: clicking empty space deselects,
    // and being evicted from the editor by a stray click is not what "stays open" means.
    const node =
      selection?.kind === 'part'
        ? scene.parts.find((q) => q.id === selection.id)
        : selection?.kind === 'component'
          ? scene.components.find((c) => c.id === selection.id)
          : undefined
    if (node === undefined) return open
    return ancestorsOf(node, componentMap).some((x) => x.id === open.id) ? open : null
  }, [selection, openCabinetId, scene.components, scene.parts, componentMap])

  // Remember what the derivation settled on, so the next selection can be measured against it.
  // Adjusted during render rather than in an effect: the derivation is idempotent — feed its own
  // answer back and it returns the same one — so React re-runs this component once and settles,
  // with no committed render carrying the stale value. `set-state-in-effect` rejects the effect
  // form for exactly the cascade it would cause here.
  if ((selectedCarcase?.id ?? null) !== openCabinetId) {
    setOpenCabinetId(selectedCarcase?.id ?? null)
  }

  const [cabinetTab, setCabinetTab] = useState<CabinetTab>('section')
  const [setupReviewStatus, setSetupReviewStatus] = useState('')
  const [mainView, setMainView] = useState<'model' | 'plan'>('model')
  // Top-level perspective. The initial value and hash changes use the same parser as the static
  // prototype's #view links; switching views writes the hash so the URL stays shareable.
  const [perspective, setPerspectiveValue] = useState<Perspective>(
    () => perspectiveFromLocation() ?? 'workbench',
  )
  const setPerspective = useCallback((next: Perspective) => {
    setPerspectiveValue(next)
    const view = next === 'workbench' ? 'workspace' : next
    window.history.replaceState(null, '', `#view=${view}`)
  }, [])
  useEffect(() => {
    const onHashChange = () => {
      const next = perspectiveFromLocation()
      if (next !== null) setPerspectiveValue(next)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])
  const [showGrid, setShowGrid] = useState(true)
  // S3: selected mode in the Viewport Modes perspective. Scoped UI state — the real interaction
  // mode still lives in `mode` (useInteractionMode); this only selects which spec is displayed.
  const [vmModeId, setVmModeId] = useState<string>('select')
  const isWorkbench = perspective === 'workbench'
  const isModes = perspective === 'modes'
  const isManufacture = perspective === 'manufacture'
  const isProject = perspective === 'project'

  // Only a cabinet gets a gizmo: an anchor lives on a carcase and nothing else has a placement to
  // edit. `selectedCarcase` is already the open-cabinet rule, so reusing it keeps one answer to
  // "which cabinet is being worked on" rather than introducing a second pick.
  const gizmoTarget = useMemo(
    () =>
      selectedCarcase === null
        ? null
        : { id: selectedCarcase.id, centre: gizmoCentreOf(selectedCarcase, scene.materials) },
    [selectedCarcase, scene.materials],
  )

  // One selection, not two. This used to be `sectionPick` — a second piece of state the elevation
  // wrote and the panel read — which meant two things could disagree about which opening was
  // picked. The pick carries the cabinet it was made in, and the cabinet on screen is derived from
  // the pick — so the only selection this guard can reject is one naming a cabinet the scene no
  // longer holds. That is not inert: section ids are NOT unique across cabinets built from one
  // preset, so a stale id can name a live opening in the cabinet that is open.
  const selectedSectionId =
    selection?.kind === 'section' && selection.cabinetId === selectedCarcase?.id
      ? selection.sectionId
      : null
  const onSelectSection = useCallback(
    (sectionId: SectionId | null) => {
      const cabinetId = selectedCarcase?.id
      if (cabinetId === undefined) return
      // Deselecting an opening means "no opening", not "no cabinet". `null` would leave the editor
      // open too — the fallback above catches it — but it would blank the tree row and the
      // sidebar panel for the cabinet the click was made in.
      onSelect(
        sectionId === null
          ? { kind: 'component', id: cabinetId }
          : { kind: 'section', cabinetId, sectionId },
      )
    },
    [selectedCarcase?.id, onSelect],
  )

  // The 3D tab is the viewport "filtered to this cabinet": while one is open it shows that
  // cabinet's own parts. `Viewport` keys meshes by part id and already handles parts coming and
  // going — it must, for add and remove — so this is not a new capability, and the rebuild it costs
  // is bounded by one cabinet's part count.
  const cabinetParts = useMemo(() => {
    if (selectedCarcase === null) return scene.parts
    const mine = new Set(descendantIds(selectedCarcase.id, scene.components, scene.parts).partIds)
    return scene.parts.filter((p) => mine.has(p.id))
  }, [selectedCarcase, scene.components, scene.parts])

  // An opening's own parts, for the viewport to draw as selected. Resolved through the same
  // `carcaseOpenings` the scene tree calls, on the same parts and the same materials, so the tree
  // and the 3D model cannot disagree about which parts an opening owns. It reads `selectedSectionId`
  // rather than the raw selection so that the pick is guarded once: a section selection naming a
  // cabinet the scene no longer holds must not light up the same-numbered opening of the cabinet
  // that is open. A cabinet that cannot be resolved highlights nothing.
  const selectedIds = useMemo(() => {
    if (selectedCarcase === null || selectedSectionId === null) return []
    const groups = carcaseOpenings(selectedCarcase, scene.parts, scene.materials)
    return (
      groups?.sections.find((s) => s.sectionId === selectedSectionId)?.parts.map((p) => p.id) ?? []
    )
  }, [selectedCarcase, selectedSectionId, scene.parts, scene.materials])

  const {
    suggestions,
    sceneSuggestions,
    setHoveredSuggestion,
    setHoveredPair,
    highlightedIds,
    hoveredOutlines,
    applySuggestion,
  } = useJointSuggestions(selectedId, scene.parts, scene.joints, componentMap, {
    onAddHalfLap,
    onAddJoint,
    onAddMortiseTenon,
    onAddTongueGroove,
    onAddFingerJoint,
  })

  const {
    library,
    replaceLibrary,
    clearance,
    saveRate,
    deleteEntry,
    setClearance,
  } = useMaterialLibrary()
  const {
    hardwareLibrary,
    replaceHardwareLibrary,
    saveHardwareEntry,
    deleteHardwareEntry: deleteHardwareLibraryEntry,
  } = useHardwareLibrary()
  // Derived, never stored — the same relationship the cutting list has to the parts.
  const hardwareLines = useMemo(() => carcaseHardware(scene), [scene])
  // Driven by the Sheets tab: a nest is several seconds of work, so it runs only for a report
  // someone is actually looking at.
  const [sheetsTabOpen, setSheetsTabOpen] = useState(false)
  const nestMaterials = useMemo(() => {
    return effectiveMaterialsOf(library, scene.materials)
  }, [library, scene.materials])
  const { reports: nestReports, pending: nestPending } = useNest(
    scene.parts,
    nestMaterials,
    scene.components,
    clearance,
    sheetsTabOpen,
  )

  const [flashTarget, setFlashTarget] = useState<{ id: PartId; seq: number } | null>(null)
  const handleRotationSnap = useCallback(
    (id: PartId) => setFlashTarget({ id, seq: performance.now() }),
    [],
  )

  // The viewport and the face-interaction hooks address parts by id: a mesh click can only ever
  // land on a part, and nothing component-shaped is drawn in the 3D scene. The sidebar tree speaks
  // Selection directly, so it needs no adapter.
  const onSelectPart = useCallback(
    (id: PartId | null) => onSelect(id === null ? null : { kind: 'part', id }),
    [onSelect],
  )

  // Part visibility is its own scene action; a component has no such action because its visibility
  // is just a field on the component. A section is a region of a cabinet, not a node the scene
  // can hide, so it toggles nothing.
  const handleToggleVisible = useCallback(
    (s: Selection) => {
      if (s.kind === 'part') onToggleVisible(s.id)
      else if (s.kind === 'component')
        onUpdateComponent(s.id, (c) => ({ ...c, visible: !c.visible }))
    },
    [onToggleVisible, onUpdateComponent],
  )

  const mode = useInteractionMode({
    parts: scene.parts,
    byId: componentMap,
    onUpdate,
    onSelect: onSelectPart,
    onRotationSnap: handleRotationSnap,
    onAddJoint,
    onAddHalfLap,
    onAddMortiseTenon,
    onAddFingerJoint,
    onAddTongueGroove,
  })
  const { setMode, interactionActive } = mode

  const cameraStateRef = useRef<CameraState>({
    position: { x: 250, y: -200, z: 150 },
    target: { x: 0, y: 0, z: 0 },
  })
  const [loadedCamera, setLoadedCamera] = useState<CameraState | null>(null)
  const [fitRequest, setFitRequest] = useState(0)
  const [cuttingListOpen, setCuttingListOpen] = useState(false)
  const closeCuttingList = useCallback(() => setCuttingListOpen(false), [])
  const [drawingsOpen, setDrawingsOpen] = useState(false)
  const [readinessOpen, setReadinessOpen] = useState(false)
  const [packetVerificationOpen, setPacketVerificationOpen] = useState(false)
  const [packetComparisonOpen, setPacketComparisonOpen] = useState(false)
  const [packetExportError, setPacketExportError] = useState<string | null>(null)
  const [projectPanelOpen, setProjectPanelOpen] = useState(false)
  const [slopedTopOpen, setSlopedTopOpen] = useState(false)
  const [stockOptimisationOpen, setStockOptimisationOpen] = useState(false)
  const [grainMatchingOpen, setGrainMatchingOpen] = useState(false)
  const [openingMotionOpen, setOpeningMotionOpen] = useState(false)
  const [openingTransient, setOpeningTransient] = useState<OpeningTransient | null>(null)
  const updateOpeningTransient = useCallback(
    (value: OpeningTransient | null) => setOpeningTransient(value),
    [],
  )

  const [drawingSheets, setDrawingSheets] = useState<DrawingSheet[]>([])

  const {
    fileReady,
    fileName,
    projectName,
    project,
    activeItemId,
    canUndoProject,
    canRedoProject,
    isDirty,
    fileError,
    newFile,
    openFile,
    saveFile,
    saveAsFile,
    setProjectName,
    setProject,
    setActiveItemId,
    undoProject,
    redoProject,
    releases,
    releaseIntegrity,
    recordRelease,
    attachHandoff,
    applyReceipt,
    applyWithdrawal,
    openReleaseCopy,
    recoverySnapshot,
  } = useFile({
    scene,
    getCameraState: () => cameraStateRef.current,
    onFileLoaded: (envelope) => {
      replaceScene(envelope.scene)
      cameraStateRef.current = envelope.camera
      setLoadedCamera(envelope.camera)
    },
    onRestoreLibraries: (materials, hardware) => {
      replaceLibrary(materials)
      replaceHardwareLibrary(hardware)
    },
  })

  const setupReview = useMemo(
    () => reviewCabinetSetup({ scene, project, itemId: activeItemId, materialLibrary: library }),
    [scene, project, activeItemId, library],
  )
  const runReviews = useMemo(
    () =>
      runsOf(scene.components, scene.materials).map((run, index) => {
        const labels = run.members.map(
          (id) => scene.components.find((component) => component.id === id)?.label ?? id,
        )
        return {
          id: run.members.join('|'),
          label: `Run ${index + 1} · ${run.members.length} cabinet${run.members.length === 1 ? '' : 's'} · ${labels[0]} → ${labels[labels.length - 1]}`,
          review: reviewRunSetup({
            scene,
            project,
            memberIds: run.members,
            materialLibrary: library,
          }),
        }
      }),
    [scene, project, library],
  )
  const openSetupEditor = useCallback(
    (editor: SetupEditor, target?: SetupTargetSelection) => {
      const tabs: Partial<Record<SetupEditor, CabinetTab>> = {
        layout: 'layout',
        construction: 'construction',
        fronts: 'fronts',
        interiors: 'interiors',
        materials: 'materials',
        hardware: 'hardware',
        appliances: 'appliances',
        services: 'services',
        worktops: 'layout',
      }
      const tab = tabs[editor]
      if (tab !== undefined) {
        setCabinetTab(tab)
        setPerspective('cabinet')
      } else if (editor === 'readiness') {
        setPerspective('manufacture')
      }
      if (target === undefined) {
        setSetupReviewStatus('')
        return
      }
      if (!setupTargetExists(scene, target)) {
        setSetupReviewStatus('The target is no longer in this revision; opened the editor without selection.')
        return
      }
      setSetupReviewStatus('')
      onSelect(target)
    },
    [onSelect, scene, setPerspective],
  )

  const liveOpeningTransient =
    openingMotionOpen && openingTransient?.signature === openingSignature(scene, project)
      ? openingTransient
      : null
  const activeRoom = project.areas
    .flatMap((area) => area.rooms)
    .find((room) => room.items.some((item) => item.id === activeItemId))
  const roomCabinetIds = useMemo(
    () =>
      new Set(
        activeRoom?.items.flatMap((item) =>
          item.rootComponentIds.flatMap((id) => [
            id,
            ...descendantIds(id, scene.components, scene.parts).componentIds,
          ]),
        ) ?? [],
      ),
    [activeRoom, scene.components, scene.parts],
  )

  useEffect(() => {
    const poses = new Map<string, ReturnType<typeof wallPlacementPose>>()
    for (const room of project.areas.flatMap((area) => area.rooms)) {
      if (!room.geometry) continue
      for (const placement of room.geometry.placements)
        poses.set(placement.cabinetId, wallPlacementPose(room.geometry, placement))
    }
    if (
      !scene.components.some((c) => {
        const pose = poses.get(c.id)
        return (
          c.kind === 'carcase' &&
          pose &&
          (c.anchor !== undefined ||
            Math.abs(c.position.x - pose.position.x) > 0.001 ||
            Math.abs(c.position.y - pose.position.y) > 0.001 ||
            Math.abs(c.rotation.z - pose.rotation) > 0.001)
        )
      })
    )
      return
    syncComponents((components) =>
      components.map((c) => {
        const pose = poses.get(c.id)
        return c.kind === 'carcase' && pose
          ? {
              ...c,
              anchor: undefined,
              position: { ...c.position, ...pose.position },
              rotation: { ...c.rotation, z: pose.rotation },
            }
          : c
      }),
    )
  }, [project, scene.components, syncComponents])

  useEffect(() => {
    syncRoomInstallationSources(project)
  }, [project, scene.components, scene.parts, scene.installations, syncRoomInstallationSources])

  const detachWallPlacement = (id: string) => {
    if (
      !project.areas.some((area) =>
        area.rooms.some((room) => room.geometry?.placements.some((p) => p.cabinetId === id)),
      )
    )
      return
    setProject({
      ...project,
      areas: project.areas.map((area) => ({
        ...area,
        rooms: area.rooms.map((room) =>
          room.geometry
            ? {
                ...room,
                geometry: {
                  ...room.geometry,
                  placements: room.geometry.placements.filter((p) => p.cabinetId !== id),
                },
              }
            : room,
        ),
      })),
    })
  }

  // Shared by the Workbench plan and the S5 Project & Room plan, so a drag in either surface
  // detaches a wall placement and commits through the same undo/redo-aware scene updater.
  const selectComponentInPlan = (id: ComponentId) => onSelect({ kind: 'component', id })
  const dropComponentInPlan = (id: ComponentId, position: Vec3) => {
    const dragged = scene.components.find((c) => c.id === id)
    if (dragged === undefined || dragged.kind !== 'carcase') return
    const others = scene.components.filter(
      (c): c is CarcaseComponent => c.kind === 'carcase' && c.id !== id,
    )
    const drop = anchorForDrop(dragged, position, others, scene.materials)
    detachWallPlacement(id)
    onUpdateComponent(id, (c) =>
      c.kind !== 'carcase'
        ? c
        : drop.kind === 'anchor'
          ? { ...c, anchor: drop.anchor, rotation: { ...c.rotation, z: drop.rotationZ } }
          : { ...c, anchor: undefined, position: drop.position },
    )
  }
  const turnComponentInPlan = (id: ComponentId) => {
    detachWallPlacement(id)
    onUpdateComponent(id, (c) =>
      c.kind !== 'carcase' ? c : turnedInPlace(c, scene.materials, 90),
    )
  }

  const visibleParts = scene.parts.filter((p) => isNodeVisible(p, componentMap))
  const canExport = visibleParts.length > 0
  const closeDrawings = useCallback(() => setDrawingsOpen(false), [])

  const handleOpenDrawings = useCallback(() => {
    const { cabinets, rooms } = drawingDeckInputs(scene, project, componentMap)
    setDrawingSheets(
      buildDrawingSheets(visibleParts, projectName, cabinets, undefined, undefined, rooms, {
        materials: scene.materials,
        byId: componentMap,
      }),
    )
    setDrawingsOpen(true)
  }, [visibleParts, projectName, project, scene, componentMap])

  const handleExportStl = useCallback(() => {
    downloadBlob(
      buildBinaryStl(visibleParts, geometries, componentMap),
      `${projectName}.stl`,
      'model/stl',
    )
  }, [visibleParts, geometries, componentMap, projectName])

  const handleExportStep = useCallback(() => {
    void (async () => {
      const text = await exportStep(visibleParts)
      downloadBlob(text, `${projectName}.step`, 'application/step')
    })()
  }, [visibleParts, projectName, exportStep])

  // The shell fallback lives inside this hook's lifetime, so it can offer the current scene even
  // though the file menu (outside the boundary) is what normally writes files.
  const downloadRecovery = () => {
    const { text, filename } = recoverySnapshot()
    downloadBlob(text, filename, 'application/json')
  }

  const dismissWorkspaceGroup = () => {
    setSlopedTopOpen(false)
    setStockOptimisationOpen(false)
    setGrainMatchingOpen(false)
    setOpeningMotionOpen(false)
    setOpeningTransient(null)
    setImportCatalogue(false)
    setComparisonRelease(null)
  }

  const dismissModalGroup = () => {
    setCuttingListOpen(false)
    setDrawingsOpen(false)
    setReadinessOpen(false)
    setPacketVerificationOpen(false)
    setPacketComparisonOpen(false)
  }

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (slopedTopOpen) {
        if (e.key === 'Escape') setSlopedTopOpen(false)
        return
      }
      if (stockOptimisationOpen) {
        if (e.key === 'Escape') setStockOptimisationOpen(false)
        return
      }
      if (grainMatchingOpen) {
        if (e.key === 'Escape') setGrainMatchingOpen(false)
        return
      }
      if (openingMotionOpen) {
        if (e.key === 'Escape') {
          setOpeningMotionOpen(false)
          setOpeningTransient(null)
        }
        return
      }
      // A dialog owns every key until it closes: F/C/J/L/M/B/T, H, Delete and Ctrl+Z/S/O/N
      // belong to the dialog, not the workbench behind it. Escape stays with the dialog's own
      // handler, which already closes it and restores focus.
      if (hasOpenDialog()) return
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      const mod = e.metaKey || e.ctrlKey

      // Delete, H and Ctrl+D act on the *selection*. Arrow keys in the scene tree move focus without
      // selecting, so a focused row that is not the selected one would otherwise have its neighbour
      // removed, hidden or duplicated. Enter on the row selects it first.
      const row = e.target instanceof Element ? e.target.closest('[role="treeitem"]') : null
      const key = e.key.toLowerCase()
      if (
        row?.getAttribute('aria-selected') === 'false' &&
        (e.key === 'Delete' || e.key === 'Backspace' || key === 'h' || (mod && key === 'd'))
      )
        return

      // Non-modifier shortcuts
      if (!mod) {
        if (e.key.toLowerCase() === 'f') {
          e.preventDefault()
          setMode('snap')
          return
        }
        if (e.key.toLowerCase() === 'c') {
          e.preventDefault()
          setMode('cut')
          return
        }
        if (e.key.toLowerCase() === 'j') {
          e.preventDefault()
          setMode('dado')
          return
        }
        if (e.key.toLowerCase() === 'l') {
          e.preventDefault()
          setMode('halflap')
          return
        }
        if (e.key.toLowerCase() === 'm') {
          e.preventDefault()
          setMode('mortiseTenon')
          return
        }
        if (e.key.toLowerCase() === 'b') {
          e.preventDefault()
          setMode('finger')
          return
        }
        if (e.key.toLowerCase() === 't') {
          e.preventDefault()
          setMode('tongueGroove')
          return
        }
        if (e.key === 'Home') {
          e.preventDefault()
          setFitRequest((n) => n + 1)
          return
        }
        if (e.key === 'Escape') {
          setMode('none')
          return
        }
        if (e.key.toLowerCase() === 'h') {
          if (selectedId && !interactionActive) {
            e.preventDefault()
            onToggleVisible(selectedId)
          }
          return
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          if (selectedId && !interactionActive) {
            e.preventDefault()
            onRemove(selectedId)
          }
          return
        }
        return
      }

      // Modifier shortcuts
      const k = e.key.toLowerCase()
      if (!e.shiftKey && k === 's') {
        e.preventDefault()
        void saveFile()
      }
      if (e.shiftKey && k === 's') {
        e.preventDefault()
        void saveAsFile()
      }
      if (!e.shiftKey && k === 'o') {
        e.preventDefault()
        void openFile()
      }
      if (!e.shiftKey && k === 'n') {
        e.preventDefault()
        void newFile()
      }
      if (!e.shiftKey && k === 'z') {
        e.preventDefault()
        undo()
      }
      if ((e.shiftKey && k === 'z') || (k === 'y' && !e.shiftKey)) {
        e.preventDefault()
        redo()
      }
      if (e.shiftKey && k === 'e') {
        e.preventDefault()
        setCuttingListOpen(true)
      }
      if (!e.shiftKey && k === 'd') {
        if (selectedId) {
          e.preventDefault()
          onDuplicate(selectedId)
        }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [
    slopedTopOpen,
    stockOptimisationOpen,
    grainMatchingOpen,
    openingMotionOpen,
    saveFile,
    saveAsFile,
    openFile,
    newFile,
    undo,
    redo,
    onDuplicate,
    onRemove,
    onToggleVisible,
    selectedId,
    setMode,
    interactionActive,
  ])

  // The exporter and the release recorder must hash identical state, or every real packet reads as
  // changed since export and recording is silently refused, so both read this one object.
  const packetInputs: ProductionPacketInput = useMemo(
    () => ({
      scene,
      projectName,
      hardwareLibrary,
      materialLibrary: library,
    }),
    [scene, projectName, hardwareLibrary, library],
  )

  const workflowStatuses = useMemo(
    () => deriveWorkflowStatuses(releases, releaseIntegrity),
    [releases, releaseIntegrity],
  )

  const handleExportPacket = useCallback(() => {
    setPacketExportError(null)
    void buildProductionPacket(packetInputs)
      .then((bytes) =>
        downloadBlob(bytes as BlobPart, productionPacketFilename(projectName), 'application/zip'),
      )
      .catch((error: unknown) => {
        setPacketExportError(
          `Packet export failed: ${error instanceof Error ? error.message : 'Unknown error'}.`,
        )
      })
  }, [packetInputs, projectName])

  const handleOpenChangeReview = useCallback(() => {
    const index = releases.findIndex(
      (entry, i) => isReadable(entry) && releaseIntegrity?.[i] === 'ok',
    )
    const release = index >= 0 ? releases[index] : null
    if (release !== null && isReadable(release)) setComparisonRelease(release)
    else setPacketVerificationOpen(true)
  }, [releases, releaseIntegrity])

  const handleInspectFromManufacture = useCallback(
    (target: NonNullable<Selection>) => {
      onSelect(target)
      setMainView('model')
      setCabinetTab('3d')
      setPerspective('workbench')
    },
    [onSelect, setPerspective],
  )

  // Matched by id rather than identity: recording a release or reopening the file replaces the
  // array and re-verifies it, and unmounting the dialog then would cut its review short.
  const comparisonIndex = comparisonRelease
    ? releases.findIndex(
        (entry) =>
          isReadable(entry) &&
          entry.id === comparisonRelease.id &&
          entry.sourceSha256 === comparisonRelease.sourceSha256,
      )
    : -1
  const comparisonOpen =
    comparisonIndex >= 0 &&
    (releaseIntegrity === null || releaseIntegrity[comparisonIndex] === 'ok')
  // Closed, not hidden: reopening a file that holds the release must not bring the dialog back.
  if (comparisonRelease && !comparisonOpen) setComparisonRelease(null)

  if (!fileReady) return null

  // S2: one CabinetEditor element, reused by both the Workbench body and the dedicated Cabinet
  // Editor perspective. Only one parent is visible at a time; the same element object in two
  // positions becomes two independent React instances, so no state leaks between perspectives.
  const cabinetEditorNode = selectedCarcase === null ? null : (
    <CabinetEditor
      onApplyMotionPreview={onApplyMotionPreview}
      onApplyPullPreview={onApplyPullPreview}
      onApplyFrontsPreview={onApplyFrontsPreview}
      onApplyFinishingPreview={onApplyFinishingPreview}
      onApplyCornerPreview={onApplyCornerPreview}
      onApplyRunWorktopPreview={onApplyRunWorktopPreview}
      onApplyWorktopMachiningPreview={onApplyWorktopMachiningPreview}
      onApplyLayoutPreview={onApplyLayoutPreview}
      onApplyAppliancePreview={onApplyAppliancePreview}
      onApplyServicePreview={onApplyServicePreview}
      onApplyMaterialsPreview={onApplyMaterialsPreview}
      onApplyInteriorsPreview={onApplyInteriorsPreview}
      onApplyRunFitPreview={onApplyRunFitPreview}
      onApplyPlacementPreview={onApplyPlacementPreview}
      library={library}
      hardwareLibrary={hardwareLibrary}
      scene={scene}
      onApplyRulePreview={onApplyRulePreview}
      key={selectedCarcase.id}
      component={selectedCarcase}
      materials={scene.materials}
      tab={cabinetTab}
      onTabChange={setCabinetTab}
      selectedSectionId={selectedSectionId}
      onSelectSection={onSelectSection}
      onUpdate={(updater, historyLabel) =>
        onUpdateComponent(selectedCarcase.id, updater, historyLabel)
      }
      parts={cabinetParts}
      byId={componentMap}
      selectedPartId={selection?.kind === 'part' ? selection.id : null}
      onSelectPart={onSelectPart}
      projectName={projectName}
    />
  )

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
      }}
    >
      <ErrorBoundary
        fallback={(error, reset) => (
          <PanelFallback
            error={error}
            onDismiss={() => {
              dismissWorkspaceGroup()
              reset()
            }}
          />
        )}
        resetKeys={[
          slopedTopOpen,
          stockOptimisationOpen,
          grainMatchingOpen,
          openingMotionOpen,
          importCatalogue,
          comparisonRelease?.id ?? null,
          comparisonRelease?.sourceSha256 ?? null,
        ]}
      >
        <Suspense
          fallback={
            <div
              role="status"
              className="fixed bottom-3 right-3 z-50 rounded bg-background/90 px-3 py-1 text-sm shadow"
            >
              Loading…
            </div>
          }
        >
          {slopedTopOpen && (
          <SlopedTopWorkspace
            scene={scene}
            project={project}
            onApply={(p) => onApplySlope(project, p)}
            onClose={() => setSlopedTopOpen(false)}
            onUndo={undo}
            onRedo={redo}
            canUndo={canUndo}
            canRedo={canRedo}
          />
        )}
        {stockOptimisationOpen && (
          <StockWorkspace
            scene={scene}
            project={project}
            materials={nestMaterials}
            clearance={clearance}
            onApply={(preview, action, remnants) =>
              onApplyStockPlan(project, nestMaterials, preview, action, remnants)
            }
            onClose={() => setStockOptimisationOpen(false)}
            onUndo={undo}
            onRedo={redo}
            canUndo={canUndo}
            canRedo={canRedo}
          />
        )}
        {grainMatchingOpen && (
          <GrainMatchWorkspace
            scene={scene}
            project={project}
            materials={nestMaterials}
            clearance={clearance}
            onApply={(preview) => onApplyGrainMatchPreview(project, preview)}
            onClose={() => setGrainMatchingOpen(false)}
            onUndo={undo}
            onRedo={redo}
            canUndo={canUndo}
            canRedo={canRedo}
          />
        )}
        {openingMotionOpen && (
          <OpeningMotionWorkspace
            scene={scene}
            project={project}
            onApply={(preview) => onApplyOpeningPreview(project, preview)}
            onTransient={updateOpeningTransient}
            onClose={() => {
              setOpeningMotionOpen(false)
              setOpeningTransient(null)
            }}
            onUndo={undo}
            onRedo={redo}
            canUndo={canUndo}
            canRedo={canRedo}
          />
        )}
        {importCatalogue && (
          <CatalogueImport
            scene={scene}
            onInstall={onInstallCatalogue}
            onClose={() => setImportCatalogue(false)}
          />
        )}
        </Suspense>
      </ErrorBoundary>
      <FileMenu
        fileName={fileName}
        projectName={projectName}
        isDirty={isDirty}
        fileError={fileError}
        partsCount={scene.parts.length}
        supported={supported}
        canUndo={canUndo}
        canRedo={canRedo}
        undoLabel={undoLabel}
        redoLabel={redoLabel}
        onUndo={undo}
        onRedo={redo}
        onNew={() => {
          void newFile()
        }}
        onOpen={() => {
          void openFile()
        }}
        onSave={() => {
          void saveFile()
        }}
        onSaveAs={() => {
          void saveAsFile()
        }}
        onProjectNameChange={setProjectName}
        onImportCatalogue={() => setImportCatalogue(true)}
        onCompanyCatalogue={() =>
          window.open(
            new URL(`${import.meta.env.BASE_URL}company-auth.html`, window.location.origin).href,
            '_blank',
            'noopener,noreferrer',
          )
        }
        onProjectStructure={() => setProjectPanelOpen(true)}
        onOpeningMotion={() => {
          setSlopedTopOpen(false)
          setStockOptimisationOpen(false)
          setGrainMatchingOpen(false)
          setMode('none')
          setMainView('model')
          setCabinetTab('3d')
          setOpeningMotionOpen(true)
        }}
        onGrainMatching={() => {
          setSlopedTopOpen(false)
          setStockOptimisationOpen(false)
          setOpeningMotionOpen(false)
          setOpeningTransient(null)
          setMode('none')
          setMainView('model')
          setCabinetTab('3d')
          setGrainMatchingOpen(true)
        }}
        onStockOptimisation={() => {
          setSlopedTopOpen(false)
          setGrainMatchingOpen(false)
          setOpeningMotionOpen(false)
          setOpeningTransient(null)
          setMode('none')
          setMainView('model')
          setCabinetTab('3d')
          setStockOptimisationOpen(true)
        }}
        onSlopedTop={() => {
          setStockOptimisationOpen(false)
          setGrainMatchingOpen(false)
          setOpeningMotionOpen(false)
          setOpeningTransient(null)
          setMode('none')
          setMainView('model')
          setCabinetTab('3d')
          setSlopedTopOpen(true)
        }}
        onCuttingList={() => setCuttingListOpen(true)}
        onExportStl={handleExportStl}
        onExportStep={handleExportStep}
        onOpenDrawings={handleOpenDrawings}
        onReadiness={() => setReadinessOpen(true)}
        onVerifyPacket={() => setPacketVerificationOpen(true)}
        onComparePackets={() => setPacketComparisonOpen(true)}
        canExport={canExport}
        mainView={mainView}
        onMainViewChange={setMainView}
      />
      {/* The file menu stays outside this boundary: Open and Save must survive a shell crash. */}
      <ErrorBoundary
        fallback={(error) => <ShellFallback error={error} onDownload={downloadRecovery} />}
        resetKeys={[fileReady, activeItemId]}
      >
      <PerspectiveSwitcher
        active={perspective}
        onChange={setPerspective}
        hintRight={
          <span className="zim-hint">
            <span className="zim-sdot green" aria-hidden="true" />
            <span>
              {perspective === 'workbench'
                ? 'Model workspace'
                : perspective === 'cabinet'
                  ? '16-tab cabinet parameters'
                  : perspective === 'modes'
                    ? '15 interaction & tool modes'
                    : perspective === 'manufacture'
                      ? '8 production workflows'
                      : 'Rooms, installation and services'}
            </span>
          </span>
        }
      />
      {packetExportError && (
        <div
          role="alert"
          style={{
            flex: 'none',
            padding: '5px 12px',
            fontSize: 11,
            background: 'hsl(var(--destructive) / 0.12)',
            color: 'hsl(var(--destructive))',
          }}
        >
          {packetExportError}
        </div>
      )}
      {isWorkbench && (
        <ModelingToolbar
          activeMode={mode.activeMode}
          onSetMode={mode.setMode}
          onAddPart={() => onAdd('board')}
          onAddCabinet={() => onAddComponent(null)}
          onFrameAll={() => setFitRequest((n) => n + 1)}
          showGrid={showGrid}
          onToggleGrid={() => setShowGrid((v) => !v)}
        />
      )}
      <ReleaseStatus
        input={packetInputs}
        releases={releases}
        integrity={releaseIntegrity}
        onReview={() => setPacketVerificationOpen(true)}
      />
      {projectPanelOpen && (
        <ProjectPanel
          library={library}
          hardwareLibrary={hardwareLibrary}
          onApplyInstallationPreview={(preview) => onApplyInstallationPreview(project, preview)}
          onApplyWallFillerPreview={(preview) => onApplyWallFillerPreview(project, preview)}
          onUndoScene={undo}
          onRedoScene={redo}
          canUndoScene={canUndo}
          canRedoScene={canRedo}
          onApplyRulePreview={onApplyRulePreview}
          project={project}
          scene={scene}
          projectName={projectName}
          onChange={setProject}
          activeItemId={activeItemId}
          onSelectItem={setActiveItemId}
          canUndo={canUndoProject}
          canRedo={canRedoProject}
          onUndo={undoProject}
          onRedo={redoProject}
          onClose={() => setProjectPanelOpen(false)}
        />
      )}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
      {isManufacture ? (
        <ManufacturingWorkspace
          scene={scene}
          project={project}
          projectName={projectName}
          materialLibrary={library}
          hardwareLibrary={hardwareLibrary}
          releases={releases}
          integrity={releaseIntegrity}
          onOpenBom={() => setCuttingListOpen(true)}
          onOpenReadiness={() => setReadinessOpen(true)}
          onOpenDrawings={handleOpenDrawings}
          onExportPacket={handleExportPacket}
          onOpenComparison={() => setPacketComparisonOpen(true)}
          onOpenChangeReview={handleOpenChangeReview}
          onVerifyPacket={() => setPacketVerificationOpen(true)}
          onExportStl={handleExportStl}
          onExportStep={handleExportStep}
          onInspect={handleInspectFromManufacture}
        />
      ) : perspective === 'cabinet' ? (
        selectedCarcase === null ? (
          <section className="zim-cep-empty" aria-label="Cabinet editor — no cabinet selected">
            <div>
              <span aria-hidden="true">▦</span>
              <h2>No cabinet selected</h2>
              <p>
                Select a cabinet in the Workbench, or add one, to open the sixteen-tab parametric
                editor. The scene tree and 3D view remain in the Workbench perspective.
              </p>
              <button type="button" className="btn-accent" onClick={() => setPerspective('workbench')}>
                Back to Workbench
              </button>
            </div>
          </section>
        ) : (
          <CabinetEditorWorkspace
            tab={cabinetTab}
            onTabChange={setCabinetTab}
            review={setupReview}
            onOpenSetupEditor={openSetupEditor}
            reviewStatus={setupReviewStatus}
            preview={{
              cabinet: selectedCarcase,
              parts: cabinetParts,
              byId: componentMap,
              materials: scene.materials,
              selectedPartId: selection?.kind === 'part' ? selection.id : null,
              onSelectPart,
              selectedSectionId,
              onSelectSection,
            }}
          >
            {cabinetEditorNode}
          </CabinetEditorWorkspace>
        )
      ) : isProject ? (
        <ProjectRoomWorkspace
          project={project}
          projectName={projectName}
          scene={scene}
          releases={releases}
          activeItemId={activeItemId}
          selectedComponentId={selection?.kind === 'component' ? selection.id : null}
          canUndoProject={canUndoProject}
          canRedoProject={canRedoProject}
          onProjectChange={setProject}
          onSelectItem={setActiveItemId}
          onSelectComponent={selectComponentInPlan}
          onDropComponent={dropComponentInPlan}
          onTurnComponent={turnComponentInPlan}
          onOpenProjectPanel={() => setProjectPanelOpen(true)}
          onUndoProject={undoProject}
          onRedoProject={redoProject}
          runReviews={runReviews}
          onOpenRunSetupEditor={openSetupEditor}
          runReviewStatus={setupReviewStatus}
        />
      ) : null}
      <div
        style={{
          // S3/S4: the viewport host stays mounted across every perspective. The renderer is
          // built once in viewport.tsx; a Manufacturing or Project switch only hides it.
          display: isWorkbench || isModes ? 'flex' : 'none',
          flex: 1,
          minWidth: 0,
          minHeight: 0,
        }}
      >
        {isModes && (
          <ViewportModesNav
            activeId={vmModeId}
            onSelectMode={(id) => {
              setVmModeId(id)
              const target = MODES[id]
              if (target?.modeClass === 'A' && target.interactionMode) setMode(target.interactionMode)
            }}
            activeInteraction={mode.activeMode}
          />
        )}
        {/* Hidden, never unmounted. `viewport.tsx` builds its renderer, camera, controls and every
            mesh in a mount-once effect, so rendering the editor *instead of* it would tear all of
            that down on every selection and rebuild it on every trip to the 3D tab. A hidden canvas
            keeps rendering, which is what the app already does behind the BOM modal. */}
        <div
          key="viewport-host"
          style={{
            // The plan view replaces the viewport VISUALLY only — see the mount-once effect in
            // viewport.tsx, and the cabinet-tab rule this extends. In the Viewport Modes
            // perspective the host is always visible; the perspective owns its own layout.
            display:
              isModes
                ? 'flex'
                : mainView === 'plan'
                  ? 'none'
                  : selectedCarcase === null || cabinetTab === '3d'
                    ? 'flex'
                    : 'none',
            flex: 1,
            minWidth: 0,
            position: 'relative',
          }}
        >
          <Viewport
            parts={openingMotionOpen ? scene.parts : cabinetParts}
            motionMatrices={liveOpeningTransient?.matrices}
            previewOnly={openingMotionOpen}
            componentMap={componentMap}
            geometries={geometries}
            selectedId={selectedId}
            onPartClick={onSelectPart}
            cameraStateRef={cameraStateRef}
            loadedCamera={loadedCamera}
            fitRequest={fitRequest}
            interactionActive={mode.interactionActive}
            onFaceClick={mode.onFaceClick}
            onFaceHover={mode.onFaceHover}
            sourceFace={mode.sourceFace}
            hoveredFace={mode.hoveredFace}
            snapPhase={mode.snapPhase}
            flashTarget={flashTarget}
            highlightedIds={liveOpeningTransient?.highlightedIds ?? highlightedIds}
            selectedIds={selectedIds}
            suggestionOutlines={hoveredOutlines}
            gizmoTarget={openingMotionOpen ? null : gizmoTarget}
            onGizmoDrop={(id, centre) => {
              const dragged = scene.components.find((c) => c.id === id)
              if (dragged === undefined || dragged.kind !== 'carcase') return
              const others = scene.components.filter(
                (c): c is CarcaseComponent => c.kind === 'carcase' && c.id !== id,
              )
              const drop = dropForCentre(dragged, centre, others, scene.materials)
              detachWallPlacement(id)
              // Through onUpdateComponent like every other edit, so a gizmo drag lands in undo/redo
              // and the four-stage pipeline re-resolves anchored neighbours in the same commit —
              // exactly as the plan view's drop does.
              //
              // The drop's suggested `rotationZ` is deliberately NOT applied: that is a plan-view
              // default for a drag crossing into a corner, and a 3D drag that silently span the
              // cabinet under the pointer would be a surprise. Rotation stays the user's.
              onUpdateComponent(id, (c) =>
                c.kind !== 'carcase'
                  ? c
                  : drop.kind === 'anchor'
                    ? { ...c, anchor: drop.anchor }
                    : { ...c, anchor: undefined, position: drop.position },
              )
            }}
          />
          {isModes && <ViewportModesOverlay activeId={vmModeId} />}
        </div>
        {!isModes && mainView === 'plan' && (
          <PlanView
            scene={scene}
            room={activeRoom?.geometry}
            cabinetIds={roomCabinetIds}
            selectedId={selection?.kind === 'component' ? selection.id : null}
            onSelect={selectComponentInPlan}
            onDrop={dropComponentInPlan}
            onTurn={turnComponentInPlan}
            warnings={cornerWarnings(scene.components, scene.materials)}
          />
        )}
        {!isModes && mainView === 'model' && cabinetEditorNode}
        {!isModes && !isManufacture && !isProject && (
        <Sidebar
          scene={scene}
          occtReady={occtReady}
          occtFailure={occtFailure}
          onRetryOcct={retryOcct}
          errors={errors}
          pendingIds={pendingIds}
          nextLabel={nextLabel}
          onAdd={onAdd}
          onAddComponent={onAddComponent}
          onAddCarcase={onAddCarcase}
          parameterFor={parameterFor}
          onDetachPart={onDetachPart}
          onUpdateComponent={onUpdateComponent}
          onSetFrame={onSetFrame}
          onAddMaterial={onUpdateMaterial}
          onRemove={onRemove}
          onDuplicate={onDuplicate}
          onUpdate={onUpdate}
          onUpdateCut={onUpdateCut}
          onAddMitre={onAddMitre}
          onRemoveCut={onRemoveCut}
          onLinkCuts={onLinkCuts}
          onUnlinkCuts={onUnlinkCuts}
          lastPlacedCutId={mode.lastPlacedCutId}
          selection={selection}
          selectedSectionId={selectedSectionId}
          onSelect={onSelect}
          onToggleVisible={handleToggleVisible}
          activeMode={mode.activeMode}
          onSetMode={mode.setMode}
          statuses={mode.statuses}
          snapPhase={mode.snapPhase}
          dowelTool={mode.dowelTool}
          armDowelTool={mode.armDowelTool}
          onUpdateJoint={onUpdateJoint}
          onRemoveJoint={onRemoveJoint}
          suggestions={suggestions}
          sceneSuggestions={sceneSuggestions}
          onApplySuggestion={applySuggestion}
          onHoverSuggestion={setHoveredSuggestion}
          onHoverPair={setHoveredPair}
        />
        )}
        {isModes && (
          <ViewportModesPanel
            activeId={vmModeId}
            onActivateInteraction={setMode}
            interactionStatus={(() => {
              const spec = MODES[vmModeId]
              if (spec?.modeClass === 'A' && spec.interactionMode) {
                const active = mode.activeMode === spec.interactionMode
                return active ? (mode.snapPhase === 'source-picked' ? 'Source picked — choose the target face' : 'Mode active — click the first face') : null
              }
              return null
            })()}
            onToolAction={(id) => {
              // Class B modes with a real backend, wired to existing App actions.
              if (id === 'addPart') onAdd('board')
              else if (id === 'move') setFitRequest((n) => n + 1)
              else if (id === 'dowel') {
                // Arm the axial bore dowel tool; the user then clicks faces in the viewport.
                mode.armDowelTool('bore-axial')
                setPerspective('workbench')
              } else if (id === 'visibility' && selection) {
                handleToggleVisible(selection)
              } else if (id === 'select') {
                setPerspective('workbench')
              }
            }}
          />
        )}
      </div>
      </div>
      </ErrorBoundary>
      <ErrorBoundary
        fallback={(error, reset) => (
          <PanelFallback
            error={error}
            onDismiss={() => {
              dismissModalGroup()
              reset()
            }}
          />
        )}
        resetKeys={[
          cuttingListOpen,
          drawingsOpen,
          readinessOpen,
          packetVerificationOpen,
          packetComparisonOpen,
        ]}
      >
      <Suspense
        fallback={
          <div
            role="status"
            className="fixed bottom-3 right-3 z-50 rounded bg-background/90 px-3 py-1 text-sm shadow"
          >
            Loading…
          </div>
        }
      >
        {cuttingListOpen && (
          <BomModal
            parts={scene.parts}
            components={scene.components}
            materials={scene.materials}
            hardware={scene.hardware}
            projectName={projectName}
            onClose={closeCuttingList}
            onMaterialCostChange={onUpdateMaterial}
            onUpdateHardware={onUpdateHardware}
            library={library}
            onSaveRate={saveRate}
            onDeleteLibraryEntry={deleteEntry}
            clearance={clearance}
            onSetClearance={setClearance}
            nestReports={nestReports}
            nestPending={nestPending}
            onSheetsTabChange={setSheetsTabOpen}
            hardwareLines={hardwareLines}
            hardwareLibrary={hardwareLibrary}
            onSaveHardwareEntry={saveHardwareEntry}
            onDeleteHardwareEntry={deleteHardwareLibraryEntry}
          />
        )}
        {drawingsOpen && (
          <DrawingViewer
            key={
              drawingSheets[0]?.kind === 'installation'
                ? `${drawingSheets[0].cabinetId}/${drawingSheets[0].shelfRole}`
                : 'deck'
            }
            open={drawingsOpen}
            onClose={closeDrawings}
            sheets={drawingSheets}
            projectName={projectName}
          />
        )}
        {packetComparisonOpen && (
          <ProductionPacketComparison onClose={() => setPacketComparisonOpen(false)} />
        )}
        {packetVerificationOpen && (
          <ProductionPacketVerifier
            onClose={() => setPacketVerificationOpen(false)}
            recording={
              fileReady
                ? {
                    captureSource: () => captureProductionSource(packetInputs),
                    onRecord: recordRelease,
                    handoff: {
                      project,
                      releases,
                      fileFormatVersion: FILE_FORMAT_VERSION,
                      appVersion: import.meta.env.VITE_APP_VERSION ?? '0.0.0',
                      captureProjectFile: () => recoverySnapshot().text,
                      onAttachHandoff: attachHandoff,
                    },
                    releases,
                    integrity: releaseIntegrity,
                    workflowStatuses,
                    projectId: project.id,
                    onApplyReceipt: applyReceipt,
                    onApplyWithdrawal: applyWithdrawal,
                    onOpenReleaseCopy: openReleaseCopy,
                    onCompare: (release) => {
                      setPacketVerificationOpen(false)
                      setComparisonRelease(release)
                    },
                  }
                : undefined
            }
          />
        )}
        {comparisonRelease && comparisonOpen && (
          <ReleaseSourceComparison
            release={comparisonRelease}
            input={packetInputs}
            onClose={() => setComparisonRelease(null)}
            onInspect={(id) => {
              onSelectPart(id)
              setCabinetTab('3d')
              setMainView('model')
              setComparisonRelease(null)
            }}
          />
        )}
        {readinessOpen && (
          <ManufacturingReadiness
            {...packetInputs}
            onInspect={(selection) => {
              onSelect(selection)
              setReadinessOpen(false)
              setMainView('model')
            }}
            onClose={() => setReadinessOpen(false)}
            onOpenSheet={(cabinet, role) => {
              const sheet = buildShelfInstallationSheets(
                { cabinet, parts: scene.parts, materials: scene.materials, byId: componentMap },
                new Date().toISOString().slice(0, 10),
              ).find((s) => s.shelfRole === role)
              if (!sheet) return
              setDrawingSheets([sheet])
              setReadinessOpen(false)
              setDrawingsOpen(true)
            }}
          />
        )}
      </Suspense>
      </ErrorBoundary>
      {isWorkbench && (
        <WorkbenchStatusBar
          occtReady={occtReady}
          partCount={scene.parts.length}
          jointCount={scene.joints.length}
          activeMode={mode.activeMode}
          dirty={isDirty}
        />
      )}
    </div>
  )
}

export default App
