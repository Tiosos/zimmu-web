# Run-level Setup Review

**Date:** 2026-12-15
**Status:** Approved (all four decisions confirmed by the product owner on 2026-12-15)
**Predecessor:** `2026-12-15-setup-review-targeted-navigation-design.md`

## Problem

Cabinet Setup Review is per joinery item. A kitchen run is several related items; the same material,
edge, hardware or construction issue appears once per item, and there is no single view that says
which run is affected and how widespread the problem is.

## Goal

Aggregate the existing per-item Setup Review across one cabinet run:

- identify runs using the existing run derivation, not a second definition;
- group identical findings across member items;
- show run-level impact totals and affected item names;
- reuse “Open in …” navigation to the first target of a finding;
- remain read-only and add no new semantic rules.

## Scope

In:

- Run discovery from `runsOf(scene.components, scene.materials)`.
- Mapping run members to joinery items through `rootComponentIds`.
- Pure run review aggregator built on `reviewCabinetSetup`.
- A run-level review panel in the project/room area.
- Tests for run discovery, aggregation, deduplication, impact totals and navigation handoff.

Out:

- Editing setup values from the review.
- Cross-run analysis, whole-project dashboards and supplier/pricing review.
- New conflict rules beyond the existing per-item checks.
- Machine-specific readiness: Stage 7 remains separate.
- Changing releases, packets or workflow state.

## Recommended design

### 1. Run definition

Use `runsOf(scene.components, scene.materials)` as the only source of runs:

- a run is a connected line of carcases through honoured LEFT/RIGHT anchors;
- a free-placed carcase is its own one-member run;
- a FRONT/BACK anchored return starts a new run.

A run is mapped to joinery items by intersecting its `members` with each item’s `rootComponentIds`.
A run with no item mapping is shown as an unmapped run with a warning, not silently dropped.

### 2. Pure aggregation

Create `src/scene/runSetupReview.ts`:

```ts
export interface RunSetupReview {
  runId: string // sorted member ids
  memberIds: string[]
  itemIds: string[]
  itemNames: string[]
  findings: (CabinetSetupFinding & {
    affectedItemIds: string[]
    occurrences: number
  })[]
  impact: {
    cutlistRows: string[]
    labels: string[]
    bomLines: string[]
    operations: string[]
    drawings: string[]
    itemCount: number
  }
  warnings: string[]
}

export function reviewRunSetup(input: {
  scene: Scene
  project: ProjectStructure
  memberIds: string[]
  materialLibrary?: Record<string, MaterialDef>
}): RunSetupReview | null
```

Rules:

- Call `reviewCabinetSetup` for each item whose roots intersect `memberIds`.
- Deduplicate findings by stable finding id, accumulate `affectedItemIds` and `occurrences`.
- Sort findings by severity, then code, then id.
- Union impact lists with stable ids; `itemCount` is the number of contributing items.
- `null` means none of the supplied members are carcases in the current scene.

### 3. UI

Add a **Run setup review** section to the project/room area:

- run picker listing runs from `runsOf`, labelled by first/last member names and member count;
- summary: item count, finding count by severity, impact totals;
- grouped findings table with affected item names and occurrence count;
- existing “Open in …” action, which calls the same `openSetupEditor(editor, target)` used by the
  per-item panel.

No file state is changed by opening the picker, changing the selected run, or navigating.

### 4. Empty and stale states

- No runs: “No cabinet runs are defined in this project.”
- Run has no mapped items: show the unmapped warning and an empty finding list.
- A finding target no longer exists: reuse the existing stale-target status from targeted navigation.
- A source item is removed after review: recompute from current `scene`/`project` on render.

## Tests (written first)

- `runsOf` output remains the run source of truth; a free-placed cabinet is a one-member review.
- Items are mapped by root component ids; nested components do not create duplicate items.
- Identical finding ids are merged with correct `affectedItemIds` and `occurrences`.
- Findings sort by severity then stable id; impact lists are unique and sorted.
- A stale or unknown member returns `null`; an unmapped run produces a warning.
- UI shows run picker, sums, grouped findings and the “Open in …” action.
- No test observes a dirty flag change caused by run review or navigation.

## Decisions (confirmed 2026-12-15)

1. Use existing `runsOf` anchored runs. A free-placed cabinet is a one-member run; FRONT/BACK
   anchors start a new run.
2. Put the panel in the project/room area, close to run and item selection.
3. Deduplicate identical findings across items and show affected item names plus an occurrence count.
4. Keep “Open in …” target navigation so a run finding opens the relevant editor and selects its
   first target.
