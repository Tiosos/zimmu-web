# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Zimmu is an open-core 3D joinery design app. React 19 + TypeScript + Vite frontend, Three.js viewport, OpenCASCADE.js (WASM) geometry kernel, Comlink-bridged Web Worker.

## Behavioral Guidelines

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

### 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:

- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them — don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

### 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

### 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:

- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it — don't delete it.

When your changes create orphans:

- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

### 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:

- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:

```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

### 5. Plans at Maximum Detail (L99)

**When writing a plan, give all suggestions at L99 — maximum depth and completeness.**

- Every step must be specific enough to execute without follow-up questions.
- Include all alternatives considered, not just the chosen path.
- Surface every risk, edge case, and dependency upfront.
- Do not omit steps because they seem obvious.

L99 = the level a senior engineer would write for a team they will not be present to guide.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.

## Commands

```bash
pnpm dev          # dev server at http://localhost:5173
pnpm test         # vitest run (all unit tests, no browser)
pnpm test:watch   # vitest in watch mode
pnpm typecheck    # tsc -b --noEmit
pnpm lint         # eslint .
pnpm check:file-casing  # rejects two tracked files that differ only by case
pnpm build        # tsc + vite build (output: dist/)
pnpm coverage     # vitest coverage report
```

Run a single test file:

```bash
pnpm vitest run src/scene/useScene.test.ts
```

Run `pnpm typecheck && pnpm lint && pnpm check:file-casing && pnpm test` before every commit. A pre-commit hook enforces typecheck automatically.

## Automated Hooks

The project has Claude Code hooks configured in `.claude/settings.json`:

- **Session start (remote only)** → `pnpm install` runs automatically so the dev server, tests, and linters are ready.
- **Write/Edit any `.ts/.tsx/.js/.jsx/.css`** → Prettier auto-formats the file.
- **Write/Edit any `*.test.ts/*.test.tsx`** → The affected test file runs automatically.
- **`git commit`** → Typecheck runs before the commit proceeds.
- **Session stop with uncommitted `.ts`/`.tsx` changes** → A reminder is printed to run the full check suite.

## Architecture

```
src/
├── geom/
│   ├── occt.ts          OCCT bootstrap (initOCCT, lazy singleton); makeBox, makeCut,
│   │                    makeShape (box + cut chain), writeStep (unnamed STEP compound), ExportSpec
│   ├── occt.worker.ts   Comlink Web Worker — exposes buildPart() + exportStep()
│   ├── mesh.ts          TopoDS_Shape → MeshData (Float32Arrays) + BufferGeometry
│   ├── transform.ts     composeWorldMatrix(part) + resolveWorldMatrix(part, byId) — THREE-free
│   │                    world matrix (composed through ancestor components), parity-tested
│   ├── stl.ts           buildBinaryStl(parts, geometries) — world-space binary STL
│   ├── drawing.ts       buildDrawingSheet(part) → DrawingView[] (Face/Edge/End orthographic
│   │                    projections with cut rects, dimension lines, and cut labels). Also the
│   │                    `elevation` sheet kind: buildWallElevationSheet(s), one per wall, on its own
│   │                    ELEVATION_SCALES (down to 1:500). Part sheets record what they print —
│   │                    partId, board/dowel, cutCount, and a structured edge when built with an edge
│   │                    context — so the reconciliation reads the sheet, not the scene
│   ├── wallElevation.ts  buildWallElevation(room, wall, scene, cabinetIds) → WallElevationView in
│   │                    unscaled mm: spans (from roomAssessment's wallElevation), a chain of
│   │                    dimensions from the wall start, sill/height dimensions and the overall
│   │                    length labelled by provenance. assemblyDimLine places its dimensions
│   │                    through the same ring as a cabinet view; the Room panel embeds the same
│   │                    sheet via buildSvg(sheet, { embedded: true })
│   ├── hiddenLine.ts    Span + subtractIntervals + EPS — the occlusion rule, stated once.
│   │                    Visible spans, then its own complement for the dashed ones
│   ├── assembly.ts      buildAssemblyViews(parts, byId, cabinet, materials) → three
│   │                    orthographic views of a whole cabinet in unscaled mm: silhouettes,
│   │                    hidden edges, the near-half cull, dimension chains, bores. Also
│   │                    the em table (RING_EM/TICK_EM/TEXT_GAP_EM/CHAR_EM) all three
│   │                    renderers size their annotation ring from
│   ├── __fixtures__/cabinetSheet.ts  cabinet + partsOfCarcase(params) — the parts a
│   │                    carcase implies, built the way regenerateComponents builds them
│   └── occt.test.ts     Smoke tests (live OCCT skipped in Node)
├── scene/
│   ├── types.ts         Canonical types: ZimmuFile, Scene, Part/BoardPart, CutDef (incl. hole-array),
│   │                    MaterialDef, HardwareItem, Joint, Component, CarcaseParams, FaceHit, CameraState
│   ├── useScene.ts      Scene state + geometry lifecycle + undo/redo + exportStep +
│   │                    cut linking + materials/hardware CRUD
│   ├── useFile.ts       File System Access API save/open/new + IDB auto-reopen
│   ├── idb.ts           IndexedDB wrapper (v4) — four stores: handles (FileSystemFileHandle),
│   │                    library (material cost rates and sheet stock), settings (tool
│   │                    clearance) and hardware (catalogue prices). Review drafts are NOT here:
│   │                    they live in a separate database, zimmu-review-drafts, owned by
│   │                    src/ui/localChangeReviewStore.ts
│   ├── utils.ts         shapeKey() — geometry cache key from Part dimensions + cuts
│   ├── snapMath.ts      Pure face/cut geometry math (faceAxes, computeSnapDelta) — no React
│   ├── useSnap.ts       Face-to-face snap-align interaction state machine
│   ├── useAddCut.ts     Click-a-face-to-add-joinery-cut interaction state machine
│   ├── useInteractionMode.ts  Coordinator composing the six gesture hooks into one activeMode + normalized viewport bundle
│   ├── useMaterialLibrary.ts  Loads/persists material cost rates via idb.ts library store
│   ├── effectiveMaterials.ts  effectiveMaterialsOf(library, scene.materials) + withoutUse — the library merge the
│   │                    packet, reconcileScene, BomModal and App's nest materials all call
│   ├── componentTree.ts  Pure tree helpers (index, ancestor walk, descendant collection,
│   │                    cycle guard, orphan promotion) — no React, no THREE
│   ├── anchor.ts        rotatedBounds + translatedBounds + anchoredPosition — where an anchored
│   │                    cabinet's origin goes. The AABB form of the meeting-face rule, so a turned
│   │                    cabinet needs no special case
│   ├── carcaseBounds.ts carcaseBounds(params, thicknessOf) — what a cabinet OCCUPIES: applied back,
│   │                    overlay front, face frame and toe kick included. Material slots only,
│   │                    never overrides
│   ├── carcaseWorldBounds.ts  worldBoundsOf / localRotatedBoundsOf — where a cabinet's occupied
│   │                    box actually is. The one statement of rotate-then-translate, read by
│   │                    resolvePlacement, runs.ts, dragAnchor.ts and the plan view
│   ├── resolvePlacement.ts  Pure Scene → Scene; derives every anchored carcase's position, detaches
│   │                    a dangling or cyclic anchor and freezes that cabinet where it was
│   ├── runs.ts          runsOf(components, materials) → Run[] — maximal chains joined by left/right
│   │                    anchors, undirected, in geometric order. A front/back anchor starts a new run
│   ├── dragAnchor.ts    SNAP_MM + anchorForDrop — what anchor would put the cabinet here. Inverts
│   │                    anchoredPosition, reading anchor.ts's own face tables. Pure, no DOM.
│   │                    Also reports the target's rotation as a UI default
│   ├── turnCabinet.ts   turnedInPlace(c, materials, degrees) — a turn plus the compensating
│   │                    translation, so a cabinet turns about its footprint centre rather than
│   │                    swinging around its own front-left-bottom corner
│   ├── blindCorner.ts   BLIND_CLEARANCE + blindWidthOf + cornerWarnings — the blind portion must be
│   │                    at least as wide as the run returning into it is deep
│   ├── moveGizmo.ts     gizmoCentreOf / positionForCentre / dropForCentre — where a move gizmo's
│   │                    handles sit and what its drag means. The centre↔origin conversion stated
│   │                    once, so the gizmo and the plan view resolve a drop identically
│   ├── carcaseRoles.ts   Pure CarcaseParams → ordered RoleSpec[] (role key, dims, local
│   │                    position/rotation) — the whole geometry of a carcase. Interior
│   │                    division comes from the section tree, not from scalar parameters.
│   │                    Also frontGeometryOf (what every front is measured against) and
│   │                    faceFrameContactPairs
│   ├── faceFrame.ts     faceFrameGeometry(root, outer, frame) — stiles, rails and each leaf's
│   │                    opening inside the frame, or null where it declines. The whole frame rule,
│   │                    stated once and read by three consumers, none of which reads another
│   ├── sectionTree.ts   Section tree types + resolveSections (tree → rectangles + division
│   │                    boxes), boundsOf (what encloses a section), validateSection. Pure
│   ├── sectionInterior.ts  sectionInteriors(root, tree) — every leaf that asks for shelving, with
│   │                    its rect and bounds; sectionOpenings (every leaf, shelved or not),
│   │                    setInterior and setFrontOn for the panel; defaultInterior, seedInteriors,
│   │                    firstInterior for the migration, the presets and the legacy shim
│   ├── sectionNodes.ts  sectionNodes(openings, parts) — which opening owns which part, read
│   │                    off the role keys that already say so. The only place a role key is
│   │                    taken apart to recover the section id inside it
│   ├── carcaseOpenings.ts  carcaseOpenings(component, parts, materials) — the whole chain from a
│   │                    cabinet to which opening owns which part, or null if it cannot be
│   │                    resolved. Stated once because the scene tree and the 3D highlight both
│   │                    ask it
│   ├── hardwareCatalogue.ts  Stated key → {name, unit} for every hardware item, plus runnerKeyFor
│   │                    and hingeKeyFor. Data only — the frontMachining.ts of the BOM
│   ├── carcaseHardware.ts  carcaseHardware(scene) → HardwareLine[] — what the cabinets need
│   │                    bought, counted off the bores they already emitted
│   ├── useHardwareLibrary.ts  Loads/persists hardware prices via the idb hardware store
│   ├── frontCells.ts   frontCells(root, tree, geometry) — the section tree as rectangles on the
│   │                    cabinet's front face, reveals already taken. The one statement of the
│   │                    reveal rule, for all three mounts, framed or not
│   ├── frontMachining.ts  Every hinge and slide figure as a named constant, plus cupRow /
│   │                    plateScrewRows / slideScrewRow. Stated 32 mm-system values, not derived
│   ├── editSection.ts   Every change to the section tree's *shape*: splitSection, unsplitSection,
│   │                    setSectionSize. Pure and total — an id naming nothing returns the tree
│   ├── migrateSections.ts  legacyToSection(dividers, fixedShelves, width, thickness) — the one
│   │                    place pre-v13 divider/shelf parameters become a tree
│   ├── resolveThickness.ts  roleThicknessFor(slots, materials, overrides) → (role) => thickness.
│   │                    The single statement of where a panel's thickness comes from
│   ├── resolveJointKind.ts  jointKindFor(joints, componentId) → (housingRole, housedRole) => kind.
│   │                    Its mirror for joinery, plus carcaseJointId — the one place a joint's
│   │                    deterministic id is spelled
│   ├── changeJointKind.ts  Converts a joint between dado and screw, checking the pairing is legal
│   ├── cutOwnership.ts  isJointOwned / isOwnedBy — asked in seven places, stated once
│   ├── regenerateComponents.ts  Pure Scene → Scene; carcases emit driven parts + driven joints,
│   │                    reconciled against existing parts by stable role key. Runs before reconcileJoints
│   ├── drawerBox.ts     RunnerFamily, DrawerParams and drawerBoxMetrics — the one statement of a
│   │                    drawer box's geometry, read by both generators so neither reads the other's
│   │                    output. Every stated figure lives here
│   ├── regenerateDrawers.ts  Pure Scene → Scene; one of two passes that add or remove components.
│   │                    Reconciles one drawer per drawer-front opening, then emits its five boards
│   ├── regenerateFaceFrames.ts  Pure Scene → Scene; the other. One frame per framed cabinet,
│   │                    reconciled by cabinet, whose boards are the stiles and rails
│   ├── reconcileBoards.ts  reconcileBoards + GeneratedBoard — a component's boards against what it
│   │                    now wants, by role key. Shared by the drawer and frame passes so the
│   │                    detached-board preservation rules are stated once
│   ├── nearestCarcase.ts  nearestCarcase(node, byId) — which cabinet a part belongs to, asked by
│   │                    the cutting list and the hardware BOM and stated once
│   ├── carcasePresets.ts  CARCASE_PRESETS — Base/Wall/Tall parameter bundles (data only)
│   ├── grain.ts         Grain convention stated in carcase axes + grainFieldFor() — the board
│   │                    field is derived from orientedPanel's axis map, never hand-tabulated.
│   │                    Also isSwapped: whether the cutlist reports a board's width as its length
│   ├── edgeBanding.ts   edgeRuleOf (role → carcase directions) + edgesOf(part, byId, materials) +
│   │                    cutSizeOf + edgeCode + bandedEdgeLengths + cutPartOf. Banding is derived on
│   │                    read; the cutlist, BOM, nest and part sheet all call this module
│   ├── releases.ts      Recorded production releases: ProductionRelease, parseReleases (structure only,
│   │                    damaged entries kept as unreadable), verifyReleases (async SHA-256), recordRelease
│   │                    (the refusal rules). Stored in ZimmuFile.releases, outside Scene and project history
│   └── palette.ts       PART_COLORS preset swatches
├── nest/
│   ├── mask.ts          occupancyMask(part, clearance) — 1 mm occupancy bitmask in BOARD axes,
│   │                    dilated by half the clearance; carries its own `pad`
│   ├── nest.ts          allowedRotations + rotateMask + nestSheets — bottom-left first fit onto
│   │                    stock sheets, reporting placements, utilisation and `unplaced`
│   └── nest.worker.ts   Comlink worker — takes PARTS, masks and nests them in one hop
├── render/
│   └── viewport.tsx     React-wrapped Three.js canvas + OrbitControls + raycaster (emits FaceHit)
├── ui/
│   ├── FileMenu.tsx     Top menu bar (File menu, project name, undo/redo, BOM modal, export)
│   ├── sidebar.tsx      Composition shell: SceneTree + selected-node editor + mode buttons
│   ├── EditPanel.tsx    Selected-part editor (moved out of sidebar.tsx): label, material,
│   │                    ColorControl, dims, position, rotation, cuts (with cut-linking),
│   │                    joints, hole-arrays, linked hardware
│   ├── DimInput.tsx     Dimension number field with debounced commit
│   ├── SceneTree.tsx    Sidebar hierarchy over components + parts: expand/collapse, selection,
│   │                    per-node visibility, driven/detached badges
│   ├── CarcasePanel.tsx  Carcase parameter form (collapsible sections) driving regenerateComponents
│   ├── CabinetEditor.tsx  The cabinet edit level: Section/Front/Top/End/3D subtabs over the main
│   │                    pane. Front/Top/End render CabinetProjection; 3D renders nothing —
│   │                    App shows the viewport behind it. Front/Top/End also carry the
│   │                    cabinet's own SVG and DXF export buttons
│   ├── PlanView.tsx     The whole job from above as interactive SVG: a footprint per cabinet, a
│   │                    dashed outline per run, drag to move or to anchor. The second interactive
│   │                    SVG, following SectionElevation's precedent
│   ├── SectionElevation.tsx  The cabinet's front elevation as interactive SVG: a clickable cell
│   │                    per leaf, a bar per division. The only opening picker
│   ├── SectionToolbar.tsx  What can be done to the selected cell — split across/down, merge,
│   │                    size — every button routed through editSection.ts
│   ├── CuttingList.tsx  Grouped cutting-list table with material cost popover + CSV export
│   ├── BomModal.tsx     Three-tab modal: Boards (cutting list), Hardware (BOM), Library
│   │                    (persistent material rates)
│   ├── HardwareTab.tsx  Hardware BOM table + inline add/edit/delete
│   ├── HardwareEditPanel.tsx  Reusable hardware item form (name, qty, unit, supplier,
│   │                    part #, unit cost, notes)
│   ├── DrawingViewer.tsx  Modal for 2D shop drawings (Face/Edge/End views) with SVG/DXF export
│   ├── buildSheetSvg.ts  Placement[] → SVG of one nested sheet (origin bottom-left, y flipped)
│   ├── SheetsTab.tsx    Per-material yield: sheet count, utilisation, cost, per-sheet SVG
│   ├── buildCsv.ts      groupParts() + finishedDimensions()/cutDimensions() (grain decides the length;
│   │                    Length/Width are the cut size, finished size and edge code beside them) +
│   │                    isNestable() + groupEdgeBand() + CSV serialization for cutting list + hardware.
│   │                    Rows carry members ({id, label, cuts}) and edgeMaterialList;
│   │                    buildCsvFromRows / buildDowelCsvFromRows serialise already-grouped rows so
│   │                    the packet groups once
│   ├── outputReconciliation.ts  reconcileOutputs(sheets, boardRows, dowelRows) → ReconResult: matches
│   │                    part sheets to cutlist members by part id and compares label, material, colour,
│   │                    size, cut count and edges, plus each row's printed qty/labels/cuts against its
│   │                    members. A coverage, duplicate-id and grouping-key check: orientation, edge
│   │                    derivation and cut count are not independent. Capped, totally ordered,
│   │                    advisory. reconcileScene builds the same inputs from the live scene
│   ├── ReconciliationSection.tsx  Read-only readiness-panel section for a ReconResult
│   ├── buildSvg.ts      DrawingSheet → SVG (orthographic views + dimensions + cut labels)
│   ├── buildDxf.ts      DrawingSheet → DXF (CAD-friendly format)
│   ├── CabinetProjection.tsx  One orthographic view of a cabinet, fitted to the pane. Reads
│   │                    the same AssemblyView the assembly sheet does; clickable per part
│   ├── sheetFilename.ts  Names a drawing file — shared by the drawings deck and the
│   │                    cabinet editor's own export buttons, so both agree
│   ├── download.ts      downloadBlob() — Blob + anchor click (browser-agnostic delivery)
│   └── useDebouncedCallback.ts  Debounce hook used in dimension inputs
├── components/ui/       Radix-based shadcn-style primitives (button, select, tooltip,
│                        collapsible, scroll-area, input, label, separator, …)
├── lib/utils.ts         cn() — clsx + tailwind-merge class helper
├── App.tsx              Composes useScene + useFile + useSnap + useAddCut +
│                        useMaterialLibrary + Viewport + Sidebar + FileMenu +
│                        BomModal + DrawingViewer + CabinetEditor. Owns the
│                        cabinet selection, its subtab, and the section pick
├── main.tsx
└── vite-env.d.ts        Ambient declarations for opencascade.js
```

### Modules not listed in the tree above

The tree above predates most of the cabinet-workflow features, and `src/scene/` (about 130 files) and `src/ui/` (about 110) have grown well past it. It is a map of the original seams, not an inventory — do not read a module's absence as meaning it does not exist. For anything newer, the feature guides in `docs/cabinet-*.md`, `docs/production-*.md` and `docs/machining-schedule.md` are the reference, each paired with an `e2e/` spec of the same name. `project-structure.html` carries the regenerated file trees. The areas it does not describe:

- `src/company/` — the optional catalogue publishing editor (see *Company catalogue service* below).
- Room and installation: `roomInstallation.ts`, `RoomInstallationWorkspace.tsx`, wall fillers, door/drawer opening motion (`docs/cabinet-room-installation.md`, `docs/cabinet-opening-motion.md`).
- Run-level features: worktops, plinths, splashbacks, run panels, run fit (`docs/cabinet-run-*.md`, `docs/cabinet-worktop-machining.md`).
- Cabinet detail: pull layout, hinges and runners, finishing panels, appliance services, corner assemblies, sloped tops, grain matching, stock optimisation (`nest/stockOptimisation`).
- Reuse: layout library and construction preset library (both localStorage-backed, try/catch-guarded), pinned construction rules.
- Shared helpers: `src/lib/lazyNamed.ts` (`React.lazy` for a named export — `App` lazy-loads the workspaces, `BomModal`, `DrawingViewer` and the packet/release screens behind one `Suspense`, so a test that opens one must `await` it) and `src/lib/a11y.ts` (`activateOnKey`: Enter/Space for a non-`<button>` control, answering only for the element itself; `useModalFocus`: initial focus, a Tab trap and focus return for a div-overlay dialog, with a module-level stack so only the newest dialog traps; `navigateTree`: arrow-key movement over a `role="tree"`; `usedKeyboardLast`: whether the last input was a key rather than a pointer — `EditPanel` focuses its name field on selection only when it was not, and `vitest.setup.ts` resets it after each test). A new modal should call `useModalFocus` on its `role="dialog"` panel (`tabIndex={-1}`) — `BomModal`, `DrawingViewer` and `ProjectPanel` do. Seven other modals use native `<dialog>` + `showModal()` instead; do not convert a div overlay to it without checking its Radix popovers, which portal to `<body>` and would render *under* the dialog's top layer. `SceneTree` is one tab stop (roving `tabindex` set on the DOM in a layout effect), and moving focus there does not select, so `App`'s Delete/H/Ctrl+D shortcuts ignore a focused row that is not the selected one. `captureProductionSource` lives in `src/ui/captureProductionSource.ts`, separate from `buildProductionPacket.ts`, so the always-mounted `ReleaseStatus` does not pull `pdf-lib`/`fflate` into the main bundle.
- **Error boundaries:** three levels — root (`src/main.tsx`), shell and two panel groups (`src/App.tsx`). They catch render and lazy-load errors only; errors from event handlers, promises, timers and effects keep their own handling. `isChunkLoadError` lives in `src/lib/chunkLoadError.ts`, not with the component, because react-refresh forbids non-component exports from a `.tsx` file. A rejected `React.lazy` import is cached for the page, so only Reload truly recovers it. Mount new workspaces/modals inside the existing group boundaries, not directly under `App`; the shell boundary deliberately leaves `FileMenu` outside so Open/Save survive a shell crash, and its fallback can download a read-only `recoverySnapshot()` from `useFile`.
- Production output: production packet, its integrity verifier (`verifyProductionPacket.ts`), revision comparison and review, release source comparison (`docs/production-*.md`).

### Data Flow

`useScene` is the single source of truth for scene state (`Scene` = `parts` + `materials` + `hardware` + `joints` + `components`). It manages:

1. **Geometry lifecycle** — watches `scene.parts` for changes; calls `occt.worker.buildPart()` for any part whose `shapeKey()` changed. Geometry results are kept in a ref (`geometriesRef`) and mirrored to state. Only `shapeKey()` changes (dimensions + cuts) trigger a rebuild; position/rotation changes are applied directly in the Viewport. The engine itself can fail to load (a ~63 MB WASM download): `useScene` exposes `occtFailure` and `retryOcct`, the sidebar shows a loading line, then an alert with Retry. A failure is the engine's only until it has built something — after that a build error is that one part's. Retry replaces the worker, so nothing inside the worker needs to un-remember a failed load (see `docs/superpowers/notes/2026-10-23-wasm-delivery-notes.md`).
2. **Undo/redo** — a 50-entry history stored in refs (`pastRef`/`futureRef`). History entries carry explicit `undo`/`redo` functions (closures over the before/after state). Consecutive `onUpdate` calls to the same part coalesce into one entry via `coalesceKey`.
3. **Cut linking** — `CutDef.pairedCutId` stores a `"{partId}:{cutId}"` reference to the matching cut on the mating part; the sidebar UI lets users pair/unpair cuts for joinery profiling.
4. **Materials + hardware** — `scene.materials` (keyed by name, carries `costPerM2`) and `scene.hardware` (array of `HardwareItem`) are managed directly in `useScene`; they serialize to the `.zimmu` file.

`useFile` manages file persistence independently:
- **Save/Open/New** — uses the File System Access API (`showSaveFilePicker`, `showOpenFilePicker`). Only works in Chrome/Edge; `supported` flag is checked in `App.tsx`.
- **Auto-reopen** — on startup, reads the last `FileSystemFileHandle` from IndexedDB (`src/scene/idb.ts`) and reopens if permission is already granted.
- **Dirty tracking** — `isDirty` is computed by comparing `sceneJson(scene)` (`src/scene/sceneJson.ts`) against the last-saved snapshot. `sceneJson` is byte-identical to `JSON.stringify(scene)` but caches each array element's JSON in a `WeakMap`, so it relies on scene objects being **replaced, never mutated**: mutating a part in place would leave a stale string and hide the edit from the dirty flag. `saveFile`/`saveAsFile` freeze the scene, project and name from the exact envelope they wrote *before* awaiting the writable; edits that land while the write is in flight therefore keep the file dirty, and the next save carries them.

`useMaterialLibrary` is independent of the file — it persists to the `library` IndexedDB store so cost rates survive across files and sessions. `BomModal` merges library rates with per-project `scene.materials` through `effectiveMaterialsOf`.

`Viewport` receives `parts`, `geometries`, and `selectedId` as props. It manages Three.js objects directly in refs (no React reconciliation over meshes). Each part gets a `THREE.Mesh` + `THREE.LineSegments` for edge lines. Selection is highlighted by emissive color on the mesh and edge line color. The raycaster emits `FaceHit` (part id + world/local face normal + hit point) for the snap and cut interactions.

**Face interactions** (`useSnap`, `useAddCut`) are small state machines composed in `App.tsx`, fed `FaceHit`s from the Viewport raycaster. Both apply results through `useScene.onUpdate` (so they participate in undo/redo). All their geometry math lives in `snapMath.ts` as pure, THREE-typed-but-browser-free functions — test it directly, not through the React hooks.

**3D export** (STL + STEP) is hybrid: `resolveWorldMatrix(part, byId)` in `transform.ts` is the single source of truth for a part's world placement — it composes `composeWorldMatrix` (THREE-free, element-wise parity-tested against `THREE.Matrix4`) through every ancestor component, and equals it exactly for a top-level part. STL is built synchronously on the main thread (`buildBinaryStl`, world-space triangle soup with recomputed facet normals). STEP goes through the worker (`exportStep` → `writeStep`, an unnamed `STEPControl_Writer` compound of all solids in mm — the XCAF named-solid path is absent at runtime in opencascade.js v1.1.1, see `docs/superpowers/notes/2026-06-05-3d-export-notes.md`). Both export only **visible** parts and deliver via `downloadBlob`. If you add a `rotationOrder` other than `'XYZ'`, `composeWorldMatrix` must be revisited — it hardcodes Euler XYZ.

**2D export** (shop drawings) has two shapes. Per **part**: `buildDrawingSheet(part)` in `src/geom/drawing.ts` produces `DrawingView[]` (Face/Edge/End orthographic projections) from a single board, in board axes. Per **cabinet**: `buildAssemblyViews` in `src/geom/assembly.ts` produces three `AssemblyView`s of a whole carcase in cabinet axes, which `buildDrawingSheets` lays out as an `assembly` sheet — three views in a row, Front and End sharing a top edge so heights read straight across. The row is chosen for that alignment, **not** for the scale: once the dimension ring replaces `DIM_MARGIN + GAP`, a stacked layout reaches the same scale as a row on every preset (1:10, 1:10, 1:20). The `DrawingViewer` modal renders both as an SVG preview; `buildSvg.ts`, `buildDxf.ts` and `buildPdf.ts` serialize them, and each has to handle both kinds — a sheet that drew less in DXF than in SVG would not be the same sheet in another format. The packet and the readiness panel also **reconcile** the drawing deck's part sheets against the grouped cutlist rows (`outputReconciliation.ts`), reporting identity, quantity, size, material, colour, cut count and edge disagreements without blocking any export.

### Key Invariants

- **OCCT is browser-only.** Never call live OCCT APIs in tests — guard with `typeof window === 'undefined'` or mock the module.
- **Geometry lives in `src/geom/`**, rendering in `src/render/`. The viewport must not import OCCT directly.
- **Workers use Comlink.** `expose()` in the worker, `wrap()` in `useScene` (lazy singleton so `vi.stubGlobal('Worker', ...)` works in tests).
- **Three.js coordinate system:** +Z up (CAD convention). Don't change `camera.up.set(0, 0, 1)`.
- **`shapeKey()` is the geometry cache key.** It encodes only what changes the OCCT shape — dimensions and cut positions/sizes (not position/rotation, which the Viewport applies directly). Adding a new shape type or a shape-affecting field requires updating `shapeKey()` in `src/scene/utils.ts`.
- **`ZimmuFile` serialization** rounds floats to 6 decimal places. The current file format version is `FILE_FORMAT_VERSION = 43` in `useFile.ts` (v11 added the component tree; v12 added `backSetback`; v13 added the section tree; v14 moved thickness to materials; v15 added screw joints; v16 added section interiors; v17 added fronts; v18 added drawers; v19 added anchors; v20 added face frames; v21 added the project hierarchy; v22 added room geometry; v23 added site levels and clearance assessments; v24 added edge banding; v25 added optional pinned cabinet catalogue references and item overrides; v26 added pinned construction rules and sparse project overrides; v27 added the shared manufacturing part record (see docs/superpowers/specs/2026-10-03-manufacturing-record-design.md); v28 added recorded production releases; v29 cabinet-following finishing panels; v30 handle and pull drilling; v31 linked worktops spanning runs; v32 worktop cut-outs and machining; v33 hinge layout and drawer runner controls; v34 run-spanning plinths and splashbacks; v35–v37 cabinet materials and edge banding, appliance services and corner assemblies (three features landed together, 34 → 37; the per-feature numbers are not recorded in the source, only in the commits that bumped them: `78cb893` 34 → 37, `9d29edd` 37 → 39, `bae06a7` 39 → 42); v38–v39 room installation, wall fillers and door/drawer motion (37 → 39); v40–v42 front grain matching, stock optimisation and sloped cabinets (39 → 42); v43 shaker five-piece doors and drawer fronts — an optional `style` on a door or drawer front, absent meaning a slab). Older files first save as a new copy. The authoritative version-by-version list is `src/scene/fileFormatHistory.ts`; bumping `FILE_FORMAT_VERSION` without extending it fails `fileFormatHistory.test.ts`, and the parser does not branch on version after v20 (a later feature is an optional field, so an older file is one that lacks it).
- **A joint-owned cut may be a box **or** a hole array.** Screw fixing is the first joint whose geometry is bores, so `sourceJointId` lives on `HoleArrayCut` too and `cutOwnership.ts` states the ownership question once — seven call sites ask it. A copy that forgot a kind is how a stale bore survives its joint.
- **Box cuts may meet on purpose; their overlap is advisory.** A back-panel groove runs into the bottom housing, a shelf housing runs into the toe-kick notch, and two joint housings meet at a corner. `sourceJointId` says which joint emitted a cut but not whether the meeting was intended, so `cutIntersections.ts` reviews every shared box volume (`cut-intersection-review`) instead of blocking it, attaches a wholly contained or repeated cut (`cut-redundant-review`) to the cut that removes nothing, reports a connected group of plain overlaps once at its first cut, and names a box whose position or size is non-finite as `cut-geometry-review` instead of skipping it in silence. The broad "interactions between cuts" gap is narrowed to bevelled edges and round-stock notches, not claimed covered. A thin web is its own check: `cutWebs.ts` measures the solid material between two cuts that do **not** meet — box × box by the Euclidean gap of three axis intervals, box × drilling by composing the axial gap with the in-plane disc-to-rectangle gap, drilling × drilling by the segment distance less both radii — and reports `cut-web-review` below `MIN_REMAINING_WEB_MM`. It reads `rowDrillOf`'s clipped `axialLo`/`axialHi` and never `row.depth`, because a 30 mm through-hole on an 18 mm board stops at the back face; rebuilding that interval is how the web pass would measure a volume the exporter never removes. A pair closer than the tolerance is the overlap passes' finding, not this one.
- **A cabinet is screwed together by default**, and a screwed butt joint extends no panel. `extensionFor` returns 0 for `screw`; getting that wrong lengthens every housed panel silently. A per-joint override is read *before* the layout resolves boxes, exactly as a thickness override is — `resolveJointKind.ts` mirrors `resolveThickness.ts`. Sizing that followed the cabinet default while the joint followed the override left a 6 mm hole in the cabinet.
- **Thickness comes from the material, and overrides are read before layout.** `MaterialDef.thickness` is the authority; a part may override it (`BoardPart.overrides`), and `roleThicknessFor` in `resolveThickness.ts` states the whole rule once: explicit override, else the part's own material, else the cabinet's slot for that role (`back` → `backMaterial`, `front-` → `frontMaterial`, `stile-`/`rail-` → `frameMaterial`, everything else → `carcaseMaterial`). The layout **reads overrides before resolving boxes**, never applies them after — a 25 mm side is what makes the bottom come out at `W − 43` beside an 18 mm one. That keeps the generator a function in one direction: overrides in, boxes out. An override must never depend on a generated dimension, or the pass becomes a fixed-point iteration.
- **A fixture whose panels are all one thickness cannot test this.** Every case in the 96-case sweep is symmetric, so `openingRect` reading one side's thickness for both edges passes all of them. `panelThickness.test.ts` holds the asymmetric cases that catch it; that mutation was run and fails there and nowhere else.
- **The section tree is the only description of a cabinet's interior division.** `dividers` and `fixedShelves` are gone: splitting a section is what *creates* the partition or shelf between its children. A pre-v13 file is converted by `legacyToSection` at the `parseFile` boundary and nowhere else, so the generator never sees a legacy field. That conversion needs the carcase's **width and thickness** — a v12 divider is centred on a fraction of the gross width, while a section percentage is a share of the clear span left after divisions take their thickness, and the ratio between them depends on the panel thickness.
- **A pin row belongs to the section that needs it, not to the panel it is bored into.** `carcaseHoleArrays` asks each section what it wants and contributes those rows to the panels bounding it (`boundsOf`), so a divider between a shelved bay and a drawer bank is bored on **one face only**. Asking a panel instead — which is what a cabinet-wide `adjustableShelves` forced — bored a full-height row on both faces of every partition. A row starts `FIRST_PIN_INSET` above its **own section's floor**; there is no absolute `startHeight` any more.
- **An adjustable shelf sits on a pin the cabinet actually bored.** `pinRow(rect, spec)` in `carcaseRoles.ts` states the available pin positions once — what the section asked for, capped by what fits between its own floor and ceiling — and both the row of bores and `shelfPins` read it. Two copies of that cap would eventually seat a shelf on a pin that does not exist. Shelves spread over the **pin positions**, not over the section's height: a ten-position row covers 288 mm of a 584 mm opening.
- **A loose shelf is joined to nothing and touches nothing.** `SHELF_CLEARANCE` holds an `adj-shelf-{sectionId}-{i}` board clear of both uprights *and* of the back. A shelf flush against the back panel touches it, and a contact the generator does not name is an unjoined pair on the joinery checklist forever — twelve tests caught exactly that. `SHELF_FRONT_SETBACK` is a separate figure for a separate reason: it clears the front the cabinet will wear, which does not exist yet to be measured against.
- **Shelving is edited per opening, and one selection says which.** `sectionOpenings` lists every leaf — shelved or not, because a bare opening is the one a user wants to give shelves — and `setInterior` writes one section's spec, leaving the rest of the tree alone. `CarcasePanel` holds no pick of its own: it reads `selectedSectionId` and, finding nothing, says to pick an opening rather than falling back to the first. The dropdown it replaced was a *second* selection that could disagree with the elevation's, and the fallback silently shelved the wrong bay. The elevation and the scene tree both pick an opening and both write the same `Selection`, so there are two surfaces onto one pick rather than two picks. The pick is carried by section id, never by index: the v12 divider shim rebuilds the tree with fresh ids on every keystroke, so an index would point at a different opening. `defaultInterior` is the one statement of what a bare opening's first edit creates, and the presets read it too.
- **An opening owns a part when the part's role says so, and a divider owns nothing.** `front-`, `adj-shelf-` and `fixed-shelf-` name a leaf section; `division-{parentId}-{index}` names the section that was *split*, which is always an internal node and so never an opening — so a divider belongs to the carcase, between openings rather than in one. `sectionNodes.ts` is the only place a role key is taken apart to recover the section id inside it: three modules read a role's *family* (`grain.ts`, `resolveThickness.ts`, `carcaseRoles.ts`) and none of them parses one. A second parser is how the tree and the generator come to disagree about which door closes which opening.
- **Openings are numbered in geometric order, and one array carries it.** `sectionOpenings` sorts by `rect.x0` then `rect.z0` — bottom-left first, up a column before across to the next — so the numbering cannot be recovered from the section tree's topology, and a cabinet built two ways numbers its openings the same. `SectionElevation` indexes that array and `SceneTree` indexes `carcaseOpenings`, which is `sectionNodes` over the same array in order, so neither walks a tree of its own. Two bays cannot pin this — there tree order and geometric order agree — which is why the test that does uses a full-width top over two bottom bays and reads each number off the cell it lands inside.
- **Every change to the section tree's *shape* goes through `editSection.ts`.** `splitSection`, `unsplitSection` and `setSectionSize` share one `edit` walk that rebuilds only the spine above the named node, leaving every other branch referentially identical — which is what lets the "leaves the tree alone" tests use `toEqual` honestly. All three are total: an id naming nothing returns the tree unchanged, because a selection outlives the tree it names every time the shim rebuilds one. A split's children **inherit the parent's front and interior** and the parent's own copies are cleared; `unsplitSection` adopts the first child's, so split-then-unsplit returns a section carrying what it carried before. An SVG click handler is the worst place in the codebase for a fourth copy of those rules.
- **`axis` names the division's orientation, not the stacking direction.** `axis: 'vertical'` puts children *side by side* separated by a vertical partition; `axis: 'horizontal'` *stacks* them under a horizontal shelf. So the button labelled "Split across" — which makes a shelf — passes `'horizontal'`. A child sized by its parent's axis is labelled `Width` only when that parent splits vertically; `Height` otherwise, which is wrong half the time if the label is hardcoded.
- **Carcase z runs up and SVG y runs down, and the flip happens in one function.** `toSvg` in `SectionElevation.tsx` is the only place `H - z1` is written. Two copies of it would eventually disagree, and an upside-down cabinet looks entirely plausible until one is asymmetric — which is why the test that pins it uses a lopsided fixture and reads the rendered `y` attributes rather than the component's internals.
- **The viewport is hidden, never unmounted.** `viewport.tsx` builds its renderer, camera and every mesh in a mount-once effect, so swapping it out on a tab change would tear all of that down and rebuild it. `CabinetEditor` therefore renders *nothing* for its 3D tab and `App` toggles `display` on the wrapper instead. A unit test cannot see the difference; the e2e marks the live canvas and requires the same element back after a round trip.
- **Every visible gap equals `frontReveal`, and the two mounts measure it between different things.** `frontCells.ts` states the rule once: an overlay cell reaches to the material midline on every side and gives back half a reveal; an inset cell is the section's own rectangle and gives back a full reveal where it meets carcase material, half where it meets another front. So two *overlay* fronts sit one reveal apart because they cover the division between them; two *inset* fronts sit a division plus two reveals apart, because that division stays visible and each clears it by one. Asserting a front-to-front reveal for both would pin a cabinet that does not exist.
- **An overlay front is a contact; an inset front touches nothing.** An overlay front lands on the carcase face and is hung off it — by hinges, by whatever — which is a contact, never joinery. The rule reads the *emitted boxes* (`y1 === 0`), not `frontMount`, so the box and the contact cannot drift apart. A front appears in no joint descriptor, so `extendToward` never reaches it and it comes out face-to-face sized; that claim is counted rather than asserted, in the preset case table that moves by four contacts and zero joints.
- **A shelf sits behind an inset front, and only the section wearing one pays.** `SHELF_FRONT_SETBACK` (5 mm) is the floor, never the answer: an inset front occupies `y ∈ [0, FT]`, so the setback becomes `max(SHELF_FRONT_SETBACK, insetFrontThickness + SHELF_CLEARANCE)`. Asking the cabinet instead of the section would set every shelf in the carcase back because one opening has a door.
- **Front machining is not machining *on* fronts.** `frontMachining.ts` owns three families and only one lands on the door: a cup is bored into the door, the plate screws that carry it into the upright beside it, and a drawer's slide screws into two uprights with nothing on the front at all. So `carcaseMachining` is asked **per role**, like `carcaseHoleArrays`, and answers for a side panel as readily as for a door. Plate screws go in the upright the door is *hinged on* and no other; a two-leaf pair claims both. Which upright bounds which opening is asked through the same `boundsOf`/`boundRole` the pin rows use, so the two families cannot disagree.
- **A made front changes the boards, never the opening.** A shaker door is five boards — two stiles, two rails and a panel — but the cell's rectangle still comes from `frontCells`, so switching a door between flat and shaker leaves the opening count, the visible reveals and the door's outer extent identical. `frontStyle.ts` states the pieces and the refusal rules once; `madeFront` is the one decision about whether a style is buildable, and both the geometry pass and the machining pass read it, so a refused style cannot be half-built. A refused style emits a flat door rather than a partial assembly: a stored file must still open.
- **A made front is one front to the joinery checklist.** Its pieces touch along the frame's rebate and the panel's edges, and an undeclared contact is an unjoined pair the user is asked to resolve forever — the same defect `SHELF_CLEARANCE` exists to avoid. `carcaseContactPairs` declares the piece pairs inside one door from the emitted boxes, exactly as it declares a face frame's stiles and rails. The test that matters is a *difference*: switching a door to shaker must not change the checklist's rows.
- **A made front's hinge cup is bored into the stile, and `hingeFor`-style lookups still use the base role.** The cup is not on a door board because there is no door board: `carcaseMachining` maps the cell's hinge to `stile-l`/`stile-r` through `hingePiece`. Its edge distance is measured from the door's outer edge either way, because board y 0 on each stile is the door's own outer edge.
- **A door's board +Z is its back in both mounts, at different carcase coordinates.** `orientedPanel` maps board z → carcase y with the origin on the box min corner, so the outward face is board z = 0 whether the box is `y ∈ [−FT, 0]` (overlay, back at y = 0) or `y ∈ [0, FT]` (inset, back at y = FT). A test asserting the letters `'+Z'` proves only that the table agrees with itself — follow the face into carcase space and require it to point into the cabinet, and require the mutation to fail for **both** mounts.
- **A height carried between two panels goes through carcase space.** Board x on a door runs the height from the door's own bottom edge; board y on the upright runs it from the upright's. On a toe-kick cabinet those edges are 100 mm apart, so a plate screw height copied straight off a cup hangs the door on a slope. Read each panel's own `position.z`.
- **The hardware figures are stated, not derived.** ⌀35 cups, 22.5 mm edge distance, the hinge-count table: read off standard hardware, falsifiable by no test in this repo. A wrong figure produces a perfectly self-consistent cabinet that does not close, so treat that table as needing a woodworker's eye rather than a green suite. No vendor parameter is added — a hardware item will carry its own geometry and a parameter now would be orphaned then.
- **A fixed shelf on an `interior` is not a division.** A split with `division: 'panel'` makes a shelf *and* cuts the section in two, so each half is its own opening wanting its own front. `interior.fixedShelves` divides nothing: the section stays one leaf and wears one front, which is the only way to express a shelf *behind a door* — and why Tall 600's four shelves are interior ones under a single pair of doors. Both are housed through the same `housingsFor` table; a loose `adj-shelf-` is joined to nothing at all.
- **`useFile.ts` types `base.params` loosely, so a required `CarcaseParams` field used to be invisible to `tsc`.** `validateFileCarcaseParams` in `fileValidation.ts` now backs a `Record<keyof CarcaseParams, ...>` rule table: adding a required field without a validator rule is a compile error, and `validateCurrentFile` checks every carcase before a file reaches callers. Current-version files with invalid params are rejected; legacy/future files demote the carcase to a group. Keep `parseFile` tests for migration defaults as well — the rule table does not generate historical defaults.
- **IndexedDB schema is version 4** with four object stores: `handles` (file handle persistence), `library` (material cost rates and sheet stock), `settings` (the global tool clearance) and `hardware` (hardware catalogue prices, keyed by catalogue key). Bumping `DB_VERSION` in `idb.ts` requires adding the new store in `onupgradeneeded`. (This DB version is unrelated to `FILE_FORMAT_VERSION`.) Local change-review drafts live in a **separate** database, `zimmu-review-drafts` (store `drafts`, version 1), owned by `src/ui/localChangeReviewStore.ts`: at most `MAX_LOCAL_CHANGE_REVIEWS` drafts, holding reviewer names and notes. It is not part of the `idb.ts` versioned schema and is not cleared with the library or settings; folding it into `idb.ts` would orphan every draft already saved in users' browsers.
- **Material library vs. project materials** — `scene.materials` is per-file; `library` (IndexedDB) is global. The app merges them at the BOM layer; never conflate the two in `useScene`.
- **A cabinet's box is what it occupies, not its shell.** `carcaseBounds` is the one statement of it, and four things fall outside the shell: an applied back reaches behind `y = D`, a face frame and any door that is not inset in front of `y = 0` — half-overlay protrudes as far as overlay, and a rule asking `=== 'overlay'` counted it as nothing — and a toe kick fills `z ∈ [0, toeKickHeight]` below the carcase floor. A frame counts only where it was built, read through `frontGeometryOf`, so a declined frame occupies nothing. Anchoring on the shell floats every toe-kick cabinet its own kick height off the ground — which is what settled the question. It reads the cabinet's material **slots** only, never a part's overrides: overrides live on emitted parts, and placement runs before they exist, so reading them would make the pass a fixed-point iteration.
- **An anchor derives position; rotation is always the user's.** A corner is a cabinet that is both turned *and* anchored, and those are two separate facts. The meeting face is the one whose outward normal most opposes the target face's — realised as AABB adjacency, which needs no special case for a turned cabinet. The tempting rule, "the opposite face meets it", is wrong and **every straight-run fixture passes it**: only a corner fixture catches it, because the return cabinet's back is a plane of constant world x while the target's front is a plane of constant world y.
- **`anchor === undefined` is the detached state.** No `driven` flag exists on a carcase: presence or absence already draws the line `driven: false` draws for a part. A dangling or cyclic anchor is detached by `resolvePlacement`, which **freezes the cabinet where it last resolved** — snapping it to the origin loses it, and the dropped anchor is unrecoverable.
- **Only cycle *members* are detached, never bystanders.** Anchors form a functional graph (out-degree ≤ 1), so a walk that halts on "revisits any node I have seen" halts for every transitive ancestor of a cycle too. Detach a cabinet whose chain returns to **itself**; a chain that runs into someone else's cycle keeps its anchor, because that cycle's own members are detached on their own turn and `positionOf` then freezes their position for anyone anchored to them. The earlier rule — *detach every member of a chain that revisits an id* — shipped as a Critical bug that silently destroyed a legitimate anchor three cabinets away from the cycle.
- **A run is a straight line, so only a left or right anchor continues one.** `runsOf` builds an **undirected** graph over honoured left/right links — a cabinet on each side of one target is one run of three, because direction says who moves when the target moves, not what is in the line — and orders members **geometrically** (`x0`, then `y0`), the same choice `sectionOpenings` makes, so a run assembled from either end reads the same. A front or back anchor **starts a new run**, which is what leaves a corner as two runs to compare rather than one L-shaped one. An anchor is honoured on exactly `resolvePlacement`'s terms, and testing that guard means calling `runsOf` on **raw components**: routing the fixture through the pipeline lets `resolvePlacement` detach the cross-frame anchor first, and the clause survived its mutation until a test stopped resolving first.
- **A cabinet's world box is stated once.** `worldBoundsOf` composes `carcaseBounds` → `rotatedBounds` → `translatedBounds`; `localRotatedBoundsOf` is the same box before translation, which is what `anchoredPosition` wants for the cabinet being placed. `resolvePlacement` must translate by the position it is **computing**, never by `target.position` — stale until that write happens — so it calls the local form, not `worldBoundsOf`. Rotations are stored in **degrees** (`composeWorldMatrix` multiplies by `DEG2RAD`); a test written in radians turns a cabinet 1.57° and passes for the wrong reason.
- **World y runs back and SVG y runs down, and that flip happens in one function.** `toSvg` in `PlanView.tsx` is the only place `yMax - y1` is written — the same rule as `SectionElevation`'s `H - z1`, for the same reason. It must read the **far** edge: using `y0` gives every front-flush cabinet the same screen y, and a job flipped front-to-back looks entirely plausible until one cabinet is deeper than its neighbour, which is why the test that pins it compares a 560-deep cabinet against a 500-deep one.
- **A drop answers in anchor terms, and the arithmetic is not in the handler.** `anchorForDrop` inverts `anchoredPosition` at `gap = 0`, reading `anchor.ts`'s exported `FACE_NORMAL` and `IN_PLANE` rather than restating them — a second copy is how a drop comes to name a different face than the one the resolver honours. It is pure millimetres, so it is tested against real figures rather than through a gesture happy-dom cannot measure: happy-dom reports a **zero-sized** `getBoundingClientRect`, so any screen-to-world arithmetic in a handler is untestable there, and `PlanView`'s own drag tests pin a rect and wrap each phase in `act` (the listeners are attached by an effect, so an unflushed `pointerdown` leaves the `pointermove` landing on nothing). Candidates rank by distance on the **face's normal axis alone**: the in-plane axes are where the user is free to slide. Offsets snap to flush within `SNAP_MM` and otherwise keep what was dragged. A test expressing its figures in `SNAP_MM` moves with the constant and cannot catch it shrinking — one absolute figure is what pins that.
- **A turn is a rotation plus a translation.** A component rotates about its **local origin**, and a cabinet's origin is its front-left-bottom corner, so changing `rotation.z` alone swings a 600 × 578 base unit most of its own size across the room. `turnedInPlace` states the compensation once and preserves the **footprint centre**, which is what a plan-view turn looks like to a person. An anchored cabinet has its position rewritten by `resolvePlacement` anyway, so the free-placed one is the case that needs it. The turn wraps at 360°: a stored rotation of 3600 is the same cabinet and a worse thing to read in a file.
- **Only a front anchor makes a corner, and the blind portion is what the return run eats.** A **blind leaf** is one wearing no door — `front === undefined`, `'panel'` or `'false-front'`; `'door'` and `'drawer-front'` are the accessible part. `cornerWarnings` requires a target's blind leaves to be at least as wide as the anchored cabinet is **deep**, read off that cabinet's own `carcaseBounds` and never its world footprint — which is the same number seen through whatever rotation put it there, so reading it would make the rule depend on how the corner happens to be turned. A fixture whose blind leaf is a bare opening exercises one branch of the blind test only: dropping `'panel'` from the rule killed nothing until a panelled and a false-fronted leaf each got a case. `BLIND_CLEARANCE` is **0** — the spec's rule exactly — and is isolated because whether bare contact is enough is a woodworker's call nobody has made, not a figure anyone has checked.
- **A drop suggests a rotation; it never sets one.** `anchorForDrop` reports the target's `rotationZ` as a UI default and keeps it out of `Anchor` entirely: an anchor derives **position** only, and a corner is a cabinet both turned *and* anchored — two facts, not one. Without the suggestion the corner gesture does not work at all: dropping onto a blind unit's front face leaves the cabinet at 0°, facing out of the wall rather than along it.
- **Every placement figure a drag produces is a whole millimetre.** Both dragging surfaces work in continuous pixels, so without `roundMm` a free drop lands on something like `225.43806578321403` — **measured in the running app**, not invented. The rule sits in `dragAnchor.ts`, applied to the free position *and* to a past-the-snap offset, so the plan view and the gizmo cannot round differently and neither half is left raw. It composes with the face snap rather than replacing it: the grid rounds the figure, `SNAP_MM` still pulls a near-flush edge to flush.
- **Two cabinets standing side by side leave exactly one reveal between their doors.** The third clause of `frontReveal`'s own documentation, and the one that had no test: it was unreachable until placement could butt two carcases together, which is why the placement design named it as part of its justification. **Measured**, not derived — a 600-wide cabinet at reveal 3 emits its door 597 wide at local `x = 1.5`, so an overlay cell reaches the cabinet's **outer edge** at the cabinet boundary and gives back half a reveal there; it is the *midline* rule only where a cell meets another cell. Reasoning from the midline instead predicts a gap of `thickness + reveal` and is wrong. `adjacentFronts.test.ts` pins the gap at four reveal values so it tracks 1:1 rather than matching a constant at the preset's value.
- **A gizmo drag yields the drag to orbit, and only while a handle is held.** `TransformControls`'s `dragging-changed` sets `controls.enabled`, which is the narrowest possible suspension and the reason the gizmo needs no mode flag. Every other gesture in this app is **click**-based — snap, cut and the five joint tools are all discriminated from a drag by `handleClick`'s 4-pixel threshold — so `interactionActive` gates only the cursor and face routing and has never had to touch orbit. The gizmo is the first drag gesture, and the same `dragging` flag stops a drag that ends inside those 4 pixels from deselecting the cabinet it just moved.
- **A gizmo sits on the box, not on the origin.** A cabinet's `position` is its front-left-bottom corner, so handles placed there hang off the cabinet rather than on it. `gizmoCentreOf` and `positionForCentre` are inverses about the **occupied** box — the same centre `turnedInPlace` preserves. `positionForCentre` reads `localRotatedBoundsOf`, never `worldBoundsOf`: the translation is the very thing being solved for, and using the translated box makes the round trip drift by the cabinet's own position, which looks correct for a cabinet at the origin and for no other. The gizmo attaches to an invisible **proxy** `Object3D`, because the viewport renders parts and has no object for a component, and that proxy is never moved mid-drag — the scene re-renders on every committed drop, and yanking it back to the resolved centre while a handle is held fights the pointer.
- **A gizmo drop and a plan-view drop are the same rule.** `dropForCentre` converts centre → origin and hands off to `anchorForDrop`, adding no snapping arithmetic of its own, which is what makes a cabinet dragged in 3D land where the same cabinet dragged in plan would. It does **not** apply the drop's suggested `rotationZ`: that is a plan-view default for a corner drag, and a 3D drag that silently span the cabinet under the pointer would be a surprise. Because the gizmo offers **z**, and z is `anchorForDrop`'s in-plane `v` for a left/right/front/back face, a wall unit dragged beside another snaps flush in height through that same rule rather than one of its own.
- **Millimetres-per-pixel is the larger of the two axis ratios.** `preserveAspectRatio="xMidYMid meet"` picks the **smaller** scale so the whole viewBox fits, so the inverse is the larger ratio. Reading the x ratio alone drags at the wrong rate whenever the pane is the tall one.
- **The anchor graph is a second graph over the same components.** `wouldCycle` and `breakComponentCycles` guard `parentId`; they are the model for the anchor guard, never its implementation. An anchor may only name a cabinet with the same `parentId`, so both sit in one frame and no ancestor composition is needed — and `PlacementPanel` must not offer a target the pass would then detach.
- **The regeneration pipeline order is fixed, and it is five stages.** `resolvePlacement(scene)`, then `regenerateFaceFrames(scene)`, then `regenerateDrawers(scene)`, then `regenerateComponents(scene)`, then `reconcileJoints(scene)`, always, via `applyPipeline` in `useScene.ts`. Placement leads because `reconcileJoints` reads component position **transitively** — `deriveJoint` resolves each part's world matrix through its ancestors (`resolveWorldMatrix(housed, byId)` in `geom/dado.ts`), so a joint derived before its cabinet has moved is derived against the wrong world placement, and running placement last leaves the pipeline non-idempotent. A grep for `.position` shows none of this: the dependency runs through a matrix, and that grep is exactly what made an earlier draft of this file call the ordering a convention. Drawers lead because the carcase's slide machining reads drawer *parameters* while the drawer reads nothing the carcase *emits* — its inputs are the section tree, the drawer params and the materials, all of which exist before the carcase pass. Reversed, a new drawer front needs two passes to settle: the first bores no slide screws and the second does. The face frame leads the generators for the same reason: it reads nothing any of them emit. All five stages are pure and idempotent, and `regenerateFaceFrames` and `regenerateDrawers` are the only two that add or remove **components**.
- **A detached part is the user's.** `driven: false` means no regeneration and no deletion — a parameter change, a role disappearing, and deleting the whole component all preserve it.
- **Grain is stated in carcase axes and derived into a board field.** `grainAxisOf(role)` names the direction; `grainFieldFor(thicknessAxis, axis)` turns it into `'length'` or `'width'` through the same map `orientedPanel` uses. The role→field table in the design doc is a *consequence* — never hand-maintain a second copy of it, and **never assume grain runs along a panel's longer dimension**: a 1200 × 400 wall unit's back and a three-bay 900's shelf both run it along the shorter one.
- **The nest runs off-thread, and only while the Sheets tab is open.** A six-cabinet job is ~4.8 s (0.4 s masking, 4.4 s placement), so running one on every scene edit would compute a figure nobody is looking at. `BomModal` drives `useNest`'s `enabled` flag from its tab state *and clears it on unmount*. Masks are built **in** the worker, never posted to it: a dilated mask for a 2100 mm panel is over a megabyte.
- **A nest mask is in board axes; a placement reports material.** `occupancyMask` is dilated by `mask.pad` on every side, so `nestSheets` positions the dilated mask and reports the undilated rectangle. Never recompute the padding formula outside `mask.ts`.
- **`resolveWorldMatrix` is the single source of world placement.** For `parentId: null` it is byte-identical to `composeWorldMatrix`; call `composeWorldMatrix` directly only for a rotation that is deliberately not a world placement. The one such caller is `edgeFacing` in `edgeBanding.ts`, which builds a rotation-only matrix (zero position) from a part's *own* rotation because edge rules are stated in carcase axes; `resolveWorldMatrix` would add the ancestors' rotations and answer a different question. The mention in `occt.ts` is a comment describing the matrix layout, not a call.
- **A wall's length is labelled by where it came from, and the word "drawn" is in the label.** `lengthLabel` in `wallElevation.ts` states the rule once: a site value inside its uncertainty (floored at 0.5 mm, shared with the Room panel via `lengthVerified`) reads `3980 ±5 (site)`; outside it, both figures; none, `3983 drawn — unverified`. The Stage 2 rule is that a drawn length is never presented as a site measurement, and a label that only implied it would be one edit from breaking it. The elevation sheet's ring is sized from its **vertical** labels only — the long horizontal provenance label lies along ring 2 and needs height, not width.
- **Reconciliation reads each output's own printed data, never the scene and never one structure built from the other.** `reconcileOutputs` takes the part sheets and the grouped rows as built, and matches by part id. A check that derived the sheet's facts from the same rows it compares them with would agree with itself on every defect. Sizes compare in one canonical orientation (long, short, thickness), because a grain-width board is reported swapped by the cutlist and not by its sheet.
- **A field carried by only one output is unassessed, never agreement.** `ALWAYS_UNASSESSED` lists what the check did not compare, on every result, and a sheet built without an edge context is "edge not carried", never "unbanded": treating the absence as an empty edge would report every banded board as a mismatch and an unbanded one as agreement.
- **The packet reconciles the rows it serialises and the sheets it renders, not rebuilt copies.** It groups once and writes `buildCsvFromRows(rows)`; reconciling a second `groupParts` call would pass on a scene whose written rows differ. The survivor of that mutation needed a banded cabinet, because an unbanded fixture rebuilds identically. Row-level findings name the row's first member, and the row-level `cuts` check is skipped when a member has no sheet, which is already reported once as missing.
- **Reconciliation is a coverage, duplicate-id and grouping-key check; orientation, edge derivation and cut count are not independent checks.** The canonical sort erases orientation; both sides call `edgesOf` / `edgeCode(isSwapped)` on the same part; the sheet's cut count comes from an exhaustive switch that always equals `p.cuts.length`; a row's `qty` and `labels` are written in the same branch that pushes the member. Each catches only a deleted line, and size on a sheet is the part's own dimensions rather than a measurement of the drawn geometry. Never describe the check as verifying them.
- **A `failed` reconciliation means the builders disagree; it does not prove the PDF bytes or the CSV text.** It never blocks an export. The panel's location reads "sheet N of the checked drawing set", which is not a page of any exported file; the packet's is "PDF page N" (`reconcileOutputs`'s `locate` option).
- **A cabinet projection is one pure function with two consumers.** `buildAssemblyViews` returns **unscaled millimetres**; the pane fits them to itself and the sheet picks a standard scale. A projector that scaled would need a page size the pane does not have at render time. `drawing.ts` stays a sheet builder — merging the two would put an `if (kind === 'assembly')` through the middle of a module that does one thing.
- **Hidden-line removal here is interval subtraction, not polygon clipping.** Every generated panel is an axis-aligned box in the cabinet's frame, so an occluder covers a contiguous run of an edge. `subtractIntervals` answers both halves — `visible`, then its own complement for `hidden` — and a part is an occluder only if its eight **corners** say it is a box. Never read that off `rotation`: a board turned 180° is still axis-aligned, and a `rotation === 0` test silently exempts it. A mitred board is deliberately *not* a box: it draws as its convex hull and occludes nothing.
- **Top and End are sections; Front is not.** Pure hidden-line removal of a closed box is one solid rectangle. Measured on a Base 600 with the cull disabled: the End view shows **2 of 8** parts carrying any visible edge and Top shows **4 of 8**; with the cull, End shows 7 of 7 and Top 6 of 7. So Top and End omit everything entirely nearer than the parameter midpoint, and a part crossing the plane is drawn whole. Front is never culled — an elevation that dropped its door would be useless. The rule is stated as *a section shows the majority of what it cuts through*, never as a part count: `culled` filters parts **out**, so disabling it raises the count and any `length > 1` assertion survives the mutation.
- **A cut is through _per view_, never once per cut.** The toe-kick notch clears the side's whole thickness in End — the silhouette becomes an L — but has material behind it in Front, where the full rectangle is correct. Cuts are also built oversize on purpose (`position.z = −T/2`, `size.z = 2T`) so OCCT resolves them without a coplanar face, so a cut rectangle is clipped to its part on the way in.
- **A dimension is placed by side and ring, and sized in ems.** The projector emits neither a page offset nor a scale, because `renderDimLine` and its DXF and PDF counterparts read `offset` in sheet millimetres while start/end are already scaled — so the conversion belongs to whichever layer knows the scale, and `assemblyDimLine` in `drawing.ts` is the one place it happens. The ring itself is measured in ems from `assembly.ts`'s table, never in absolute millimetres: a ring sized in mm against a font that scaled with the cabinet clipped a Tall 600's "2100" by 71 mm, and the pane, the layout and all three renderers must agree on one statement of it. A dimension only appears in a view whose axis measures it — a toe kick is a height, so Top, whose v axis is the depth, does not carry it.
- **An open cabinet stays open while the selection lies inside it.** `App.tsx` derives `selectedCarcase` from the previously open cabinet plus the selection, not from the selection's ancestry. The narrow rule is deliberate: "the cabinet containing the selection" opens a cabinet on *any* part click, and `App` shows the viewport only while that is null or the tab is 3D — so clicking a part in the viewport would swap the viewport out for the Section elevation, and `cabinetParts` would filter 3D down to one cabinet. Both regressions are invisible at the `CabinetEditor` level, so the guard is a test that renders `App`.
- **Hardware quantity comes from the bores, and only the variant comes from the cabinet.** `carcaseHardware` counts cups for hinges, deduped `slide_` rows for runner pairs, seated `adj-shelf-` boards × the pin rows the cabinet actually bored, and `_clearance` arrays for screws — never a figure re-derived from `CarcaseParams`. That is what makes a door too thin to bore list no hinge, and a joint converted to a dado drop its screws. Only `frontMount` (which hinge) and the clear internal depth (which runner) are read from the cabinet, because no bore can distinguish an overlay hinge from an inset one — both name a *variant*, never a quantity. Counting a pin row off `adjustable.rows` looks equivalent and is not: `carcaseHoleArrays` refuses a row whose setback is inside the pin's radius while `shelfPins` seats its shelves anyway, so the parameter quotes pins for a cabinet with no pin holes in it. The pilot array is the same screws seen from the other end: counting both doubles the quote.
- **A hardware row is derived, never stored.** `scene.hardware` stays the user's hand-typed items; the generated rows are computed in `App` and priced in `BomModal`, the way the cutting list and the dowel list already are. So a hardware item needs no `driven` flag, no reconciliation and no file-format version — and a per-cabinet hardware choice, when it lands, belongs in an override bag on `CarcaseParams` rather than in a detached row.
- **A drawer's geometry is stated once and read by two generators.** `drawerBoxMetrics` in `drawerBox.ts` is a pure function of the front cell rect, the drawer's params and the materials. `regenerateDrawers` reads it to build boards; `carcaseMachining` reads it to place slide screws. Neither reads the other's output, which is the only reason the carcase and the drawer do not form a cycle through the runner height. A second copy of that height is how the box and the screws that carry it come to disagree.
- **The two runner families are not one rule with two constants.** Side-mount fixes the gap either side of the box (12.7 mm); undermount fixes the box's *interior* (opening − 42 mm at ≤ 16 mm sides, − 49 mm above), so its outside width moves with the side material. At 16 mm sides the undermount outside clearance is near 5 mm a side. Collapsing them into a per-side constant produces boxes that are wrong only for thick-sided drawers, which is the hardest kind of wrong to notice. Undermount also has no groove and needs a notched back; side-mount has a grooved bottom and a plain one.
- **A drawer box declines rather than guessing.** When `runnerKeyFor` finds no runner for the clear depth, the hardware list omits the runner *and* the drawer emits no boards. Same rule as a door too thin to bore listing no hinge.
- **`driven` on a component means what it means on a part.** Only `DrawerComponent` and `FaceFrameComponent` carry it. A detached drawer or frame is the user's: no regeneration, no deletion — and a board the user detached from a *driven* frame that is then dropped is re-homed on the cabinet rather than left naming a parent that no longer exists. Carcases and groups deliberately do not have it, because a detached carcase has no defined meaning.
- **`frame === undefined` is the frameless state, and a frame's geometry is stated once.** No `frameMode` exists, by the same rule as `anchor === undefined`. `faceFrameGeometry` takes the cabinet's front **rectangle**, never its parameters — so it carries no base-mode branch (a first draft of the plan tested `baseMode === 'ladder'`, which is the *side panel's* extent, and would have run every toe-kick cabinet's frame to the ground) and no import back into `carcaseRoles`, which would be a cycle. Stiles run full height and rails fit between them. Three consumers read it — the frame boards, the fronts, and the bounds — and none reads another's output: `drawerBoxMetrics`' shape reused.
- **`frontGeometryOf` is the one statement of what a front is measured against.** The validator, the box table, the machining and the frame pass all read it, and it carries the frame's openings **only where the frame resolved** — so a frame stage 1 declines leaves every front exactly where a frameless cabinet puts it, and the door and the frame boards cannot disagree about whether there is a frame to hang on. A full-overlay door needs no new rule on a frame (the frame's outer edge *is* the cabinet's) and stands forward by the frame's thickness; half-overlay is the midline rule an overlay front already follows at a division, applied to the frame's members, so two butted half-overlay cabinets show one stile plus one reveal; inset measures to the frame opening, flush with the frame's face.
- **A frame the stage cannot build is not an error.** A validation error refuses the **whole cabinet** — `carcaseBoxes` returns `[]` — so a framed divided cabinet or drawer front raised as an error would make the cabinet vanish when the user ticks "frame". Only the frame's own impossibilities are errors (no opening, a zero-width member, half-overlay with no frame); a stage limit is a note in the panel. For the same reason `onSetFrame` puts half-overlay back to overlay when the frame comes off.
- **A framed door is bored for no hinge until face-frame hinges exist.** A frameless cup-and-plate pattern would put its plates in a side the stile covers, and the hardware list counts hinges off those bores — so declining the bores is also what keeps a frameless hinge off the BOM. The rule a door too thin to bore already follows.
- **A frame declares its contacts, and they are honoured within one cabinet only.** Stile against rail (the spec's "internal contacts"), a member against a carcase panel's front edge (the mirror of an applied back on the rear edges), a front standing on the frame (the overlay front's contact, one surface out). `faceFrameContactPairs` reads them off the emitted boxes; the checklist honours a pair only when both boards resolve to the **same** cabinet, because every cabinet has a `left-side`. A framed Base 600 reads 10 / 10 exactly as a frameless one; before, it gained 12 open rows and 4 unresolved forever.
- **A frame's material is added when the user turns a frame on, never at load.** The migration must not touch a file's materials — the v14 test pins it — and seeding at load would add an unused material to every old file. `onSetFrame` adds it only when the scene has **no** material of that name, in the same undo step as the frame, so a user's own definition is never overwritten.
- **Which cabinet owns a part is `nearestCarcase`, never the immediate parent.** `ancestorsOf(...)[0]` is the direct parent, which is the cabinet only when the part hangs straight off it. A board under a drawer or a group answers the wrong thing. The cutting list and the hardware BOM each shipped their own version of that mistake; both now ask one function.
- **Banding never changes finished geometry.** The model is the finished size; edges are derived on read by `edgeBanding.ts` and read only by the outputs (cutlist, BOM, nest, part sheet). They stay out of `shapeKey`, regeneration and the viewport, so no edge decision can rebuild a shape. `BoardPart.edgeBanding` holds only the user's explicit per-edge decisions (`null` is an explicit "bare"), and a detached or manual board follows only those. A cabinet `edgeMaterial` that does not name edge stock (`use: 'edge'`) is no banding at all, never an error: `edgesOf` takes the materials for exactly that reason.
- **A direction becomes a board edge by rotating the edge normals, never from a table.** `edgeRuleOf` states the rule in carcase terms (a front is banded all round; a side, shelf, top, bottom or division on its front edge) and `edgeFacing` rotates each board edge's outward normal by the part's own rotation to find which one faces it. A thickness-x side's front edge is `x0` and a thickness-z bottom's is `y0`; a hand-tabulated map is how the two get swapped, and only a test against `orientedPanel` catches it. A mitred board carries no edges, like a shaped one.
- **The cut-size subtraction is stated once, in `cutSizeOf`.** A banded x-edge removes its thickness from the length and a y-edge from the width, in board axes; the cutlist reorders by `isSwapped` afterwards. A result at or below zero is a `problem` the cutlist shows, never a clamped figure. The nest masks `cutPartOf`, the same part shrunk with its through-cuts shifted, so sheet yield matches what is sawn. Grouping keys on the edge pattern too: boards of one cut size and code banded in different stock are different cuts.
- **A recorded release lives outside `Scene` and `ProjectStructure`.** `ZimmuFile.releases` holds entries that each carry the exact captured source text; putting them in `Scene` would make a snapshot contain itself, and putting them in the project would let project undo delete a release. `useFile` compares the array by reference for dirty tracking and never `JSON.stringify`s it.
- **A release stores `source` as a string, and the saved scene is not comparable to it.** Saving rounds floats to 6 dp, which would change `sourceSha256`. The string is the authority; reproduction (a later slice) must load from it.
- **`parseFile` stays synchronous, so release hashes are checked after load.** `parseReleases` validates structure only; `verifyReleases` re-hashes asynchronously. A damaged or duplicate entry is kept as `{ unreadable: true, raw }` and written back as `raw`, so one bad entry neither blocks opening nor nests on re-save. The hash check detects accidental corruption only: digests sit beside the data in an editable file.
- **Revision numbers are file-local, and a file newer than the app saves only as a copy.** Two copies of a file can each record revision N+1; identify a release across files by `packetSha256`. `pendingMigrationRef` is set for any `version !== FILE_FORMAT_VERSION` so a build never silently drops fields it does not know.
- **A release records a `review-required` assessment only with explicit acknowledgment; `technically-ready` is effectively unreachable because `manufacturing.unassessed` is constant; blocked never records.** The acknowledged count is stored as `acknowledgedReviewItems` and must equal the record's review-required findings on parse.

## Code Conventions

- TypeScript strict mode — `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax` are on.
- No `any`. Prefer explicit types over inference when the type is non-trivial.
- No comments that describe *what* the code does. Only comment *why* when the reason is non-obvious.
- Functional React components only. No class components.
- Prefer named exports over default exports for non-entry-point modules.
- Do not add abstractions or error handling for cases that cannot occur.

## CI

`.github/workflows/ci.yml` (typecheck, lint, unit tests, both builds) and `e2e.yml` (Playwright) run on pull requests and on pushes to `main` only; a newer push to a PR cancels its older run. A branch with no PR gets no CI. Do not add an e2e job to `ci.yml` — `e2e.yml` already is that job, and a second copy doubled every run.

## Dependencies

- **Package manager:** pnpm (never npm/yarn).
- `opencascade.js` is excluded from Vite's pre-bundler (`optimizeDeps.exclude`). Do not change this.
- WASM assets resolve as URLs via `assetsInclude: ['**/*.wasm']` — opencascade.js's `index.js` imports its `.wasm` and passes the URL to Emscripten's `locateFile`. Do **not** add `vite-plugin-wasm`: it ESM-instantiates `.wasm` (no default URL export), which breaks opencascade's URL import in both dev and build (the WASM kernel fails to boot).
- `stats.js` renders an FPS overlay in dev mode only (`import.meta.env.DEV`).
- **Styling:** Tailwind v4 via `@tailwindcss/vite` (no `tailwind.config.js`). UI primitives in `src/components/ui/` are shadcn-style wrappers over Radix; compose classes with `cn()` from `src/lib/utils.ts`.

## Testing

- Framework: Vitest + happy-dom + @testing-library/react.
- Tests live next to the code they test (`*.test.ts` / `*.test.tsx`).
- `vitest.setup.ts` imports `fake-indexeddb/auto` (polyfills IndexedDB for IDB tests) and aliases `globalThis.jest = vi` so `waitFor()` works with fake timers.
- **Mocking the OCCT worker in tests:** mock `comlink` and stub `Worker` *before* importing `useScene`:

  ```ts
  vi.mock('comlink', () => ({
    wrap: () => ({ buildPart: mockBuildPart }),
    expose: vi.fn(),
    transfer: vi.fn((data) => data),
  }))
  vi.stubGlobal('Worker', vi.fn(function MockWorker() {}))
  import { useScene } from './useScene'
  ```

- OCCT unit tests must skip when the WASM file is unavailable (`it.skip(...)`).
- Aim for tests on the geom seam (inputs → outputs) rather than Three.js internals.

### Mutation testing

A test that cannot fail is not evidence, so every guard added should be mutation-tested: break the
rule deliberately, watch the test fail, restore. Four rules earned the hard way:

- **Back the file up first, and restore from that copy** — `cp src/…/file.ts "$SCRATCHPAD"/file.bak`,
  then `cp` it back. **Never `git checkout`** to undo a mutation: mid-group the file carries
  uncommitted work, and `git checkout` throws all of it away. That has happened, and cost a whole
  group's edits.
- **Grep after applying, and again after restoring.** A `sed` or Python replacement that matched
  nothing looks exactly like a surviving mutation — a green run you will read as proof.
- **Predict which tests should fail before running.** When fewer fail than expected, the gap is
  usually real: a mutation that broke only the placement test and not the contact test is what
  revealed that the contact rule was reading a flag instead of the geometry it was supposed to
  follow.
- **Confirm the unmutated run is green, then read *why* the mutated one failed.** A test that is
  already red for another reason — a missing import throwing a `TypeError` — makes every mutation
  look killed. Expect an `AssertionError` naming the rule; `Tests  no tests` is a broken mutation,
  not a survivor.

## Documentation

### `docs/` directory layout

- **`docs/keyboard-shortcuts.md`** — user-facing keyboard shortcut reference; update whenever a shortcut is added or removed.
- **`docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`** — design specs (what and why) written before implementation starts.
- **`docs/superpowers/plans/YYYY-MM-DD-<topic>.md`** — step-by-step implementation plans derived from the spec. A new plan is one file per topic; some existing files are **consolidated plans** (see below) that gather a related series into one document.
- **`docs/superpowers/notes/YYYY-MM-DD-<topic>-notes.md`** — living implementation notes (decisions, surprises, workarounds); see below.

`project-structure.html` at the repo root is an architecture reference. Its prose and data-flow diagrams are hand-written; the file trees, test count, and version/date are enclosed in `<!-- AUTOGEN:NAME --> … <!-- /AUTOGEN:NAME -->` markers and regenerated from disk by `scripts/update-structure-html.mjs` (run it after adding, removing, or renaming tracked files; a release workflow also runs it). Update the hand-written prose when the source tree or data-flow diagrams change significantly.

### Consolidated plan files

Several plans in `plans/` each merge a related series of formerly-separate plans into one file (e.g. `2026-06-12-dowel.md`, `2026-07-16-joints.md`, `2026-06-01-cutting-list-bom.md`, `2026-06-05-export.md`, `2026-07-26-joint-suggestions.md`). A consolidated file opens with a title, a one-line "consolidated plan" note, and a **Sections:** index listing each sub-plan with its own spec and notes paths; each section below is the original plan verbatim, its headings demoted one level to nest under the document. The per-topic specs and notes were **not** merged — they remain one file each, and a consolidated plan links every one of them from its header. When you touch a merged-away topic, edit its section inside the consolidated plan (do not recreate the old standalone file), and keep the corresponding spec/notes files' `Plan:` pointers aimed at `<consolidated-file>.md` and the named section.

### Implementation Notes

Every spec or implementation plan must be accompanied by a living implementation notes file.

- **Location:** `docs/superpowers/notes/YYYY-MM-DD-<topic>-notes.md`
- **Purpose:** Record decisions that don't belong in the spec — why an approach was rejected, unexpected constraints discovered during implementation, workarounds, deferred ideas, and anything that would surprise a future reader of the code.
- **When to update:** Any time a decision deviates from the spec, or something non-obvious is discovered during implementation.
- **Format:** Freeform. Date-stamped bullet entries are fine. The audience is a future developer (or AI) who needs to understand *why*, not just *what*.

## Git

- Develop on a feature branch (the session's assigned `claude/*` branch); never commit directly on `main`.
- Commit messages: short imperative summary, no ticket references needed yet.

## License

UNLICENSED for v0.1 prototype. MPL 2.0 is planned at v0.5.

## Company catalogue service

`server/catalogue` is a separate Node >=22.13 API, built with `pnpm build:catalogue` and started with `pnpm start:catalogue`. Browser code must not import Node authentication/storage modules. Server tests use the Vitest node environment and signed RSA tokens. Typechecking includes `tsconfig.catalogue.json`; CI builds the server as well as CAD.

Keycloak RS256 API access tokens are verified by `jose` against the exact configured realm issuer, API audience, SPA authorised party, Bearer type and Catalogue.Access scope. An IT-owned file binds external subjects to stable canonical company/staff UUIDs and is reloaded per authenticated request; preserve old staff UUIDs when migrating to keep independent approval meaningful. Only allowlisted roles from the configured API client determine write authority; never accept a caller-supplied identity/role or a local role dropdown. Product publication requires a different authorised designer; master rules are IT-controlled. Exact draft revisions and publication base versions prevent stale commands. Published versions and audit entries are append-only SQL snapshots, committed in the same transaction as the draft transition. Do not replace these with browser-only storage. See `docs/company-catalogue-api.md` for setup and scope limits.

`src/company` is the optional publishing editor in a dedicated `company-auth.html` window. Keycloak JS initializes before React, uses standard code flow with S256 PKCE and keeps tokens in memory. CAD never redirects for authentication. Only same-origin `/api/catalogue` requests may carry API tokens; `/me` supplies canonical identity/roles. UI controls never replace server authority. Never retry conflicting/uncertain writes automatically, substitute a revision or publish dirty form data. Session generations invalidate late data after sign-out/unmount. CAD adoption uses explicit offline catalogue packages through `scene.companyCatalogues`, never shared tokens or a global registry. Packages carry reported publication evidence, not authenticated signatures. Imported products retain their own exact rule pins; scalar project and item overrides follow them. Do not auto-adopt at import/load or overwrite existing stock; update geometry only through preview/acceptance. Shared browser-safe recipe validation lives in `src/company/catalogueContent.ts`; Node auth/storage remain server-only.
