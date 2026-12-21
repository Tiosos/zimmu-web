# Cabinet Setup Review v1

**Date:** 2026-12-15
**Status:** Approved (all four decisions confirmed by the product owner on 2026-12-15)
**Predecessor:** `docs/superpowers/notes/2026-12-10-stage-6-exit-review.md`

## Problem

Cabinet setup is spread across several editors: layout, construction, fronts/drawers, shelves and
interiors, materials/edges, hardware, worktops, appliances and services. Manufacturing readiness and
the production packet check the generated outputs, but a designer still has to infer **which setup
decision** caused a finding and **where to fix it**.

The shop-floor review checklist needs exactly that link. When a packet shows a
quantity/dimension/material/edge/hardware discrepancy, the designer should be able to open one
view for the affected joinery item and see the effective setup, all relevant findings and their
affected outputs.

## Goal

Give one joinery item a read-only, explainable setup review:

- what values are effectively in force;
- where each value came from;
- which existing findings apply to the item;
- which outputs those settings affect;
- which editor to open to fix each finding.

V1 aggregates existing rules and checks. It does not invent new company standards or machine rules.

## Scope

In:

- One `JoineryItem` at a time, identified by its item id and owning room/area.
- Effective setup summary and provenance.
- Aggregated findings from existing manufacturing/readiness checks.
- Impact summary: cutlist rows, labels, BOM/hardware lines, operations and drawings.
- Navigation links into the existing editors.
- Pure model function, UI panel and tests.

Out:

- Batch apply to a run or multiple items.
- Inline editing inside the review panel.
- New semantic setup rules beyond what existing checks produce.
- Releasing, receipt import or workflow interaction.
- Machine-specific readiness: that remains Stage 7.
- Changing a recorded release or its frozen snapshot.

## Recommended design

### 1. Pure aggregation function

Create `src/scene/cabinetSetupReview.ts`:

```ts
export interface CabinetSetupFinding {
  id: string // stable: source + code + target ids, not array position
  severity: 'blocker' | 'review' | 'info'
  code: string
  message: string
  targets: { id: string; label: string; cabinetId: string | null; parentId: string | null }[]
  editor:
    | 'layout'
    | 'construction'
    | 'fronts'
    | 'interiors'
    | 'materials'
    | 'hardware'
    | 'worktops'
    | 'appliances'
    | 'services'
    | 'readiness'
}

export interface CabinetSetupValue {
  field: string
  value: string
  source: 'company-rule' | 'catalogue' | 'item-override' | 'detached-part' | 'manual' | 'unresolved'
  reference?: string
}

export interface CabinetSetupReview {
  itemId: string
  itemName: string
  cabinetIds: string[]
  effective: CabinetSetupValue[]
  findings: CabinetSetupFinding[]
  impact: {
    cutlistRows: string[]
    labels: string[]
    bomLines: string[]
    operations: string[]
    drawings: string[]
  }
}
```

Signature:

```ts
export function reviewCabinetSetup(input: {
  scene: Scene
  project: ProjectStructure
  itemId: string
  installedCatalogues?: CataloguePackage[]
  materialLibrary?: Record<string, MaterialDef>
  hardwareLibrary?: Record<string, HardwareLibraryEntry>
}): CabinetSetupReview | null
```

`null` means the item does not exist. No file schema or scene model change is needed.

### 2. Data sources

V1 reuses existing derivations rather than duplicating rule logic:

- item membership and cabinet roots from `ProjectStructure` and `scene.components`;
- cabinet provenance and effective values from the catalogue/rule flow modules;
- material/edge resolution from existing effective-material helpers;
- physical findings from `manufacturingChecks`, drilling/cut checks and the readiness snapshot;
- part lists from the existing manufacturing-record derivation used by BOM, cutlist, labels and nesting;
- drawing references from the readiness snapshot where available.

Each finding must retain its original code and target identities. The setup panel never silently
renames a finding; it adds the `editor` hint and a stable review id.

### 3. UI

Add a **Setup review** section to the cabinet editor area, available when exactly one joinery item
is selected. It shows:

1. Header: item name, JID, cutlist number, cabinet count.
2. **Effective setup** table with value and provenance.
3. **Findings** grouped by severity, each with code, message, affected part labels and a
   `Fix in <editor>` action.
4. **Impact** summary with counts and links to the corresponding existing tabs/reports.
5. Empty state: “No setup findings for this item.”

Rules:

- The panel is read-only and must not make the file dirty.
- A finding action navigates to the relevant editor and, where supported, selects the first target.
- A ready item still shows effective values; absence of findings is a result, not a hidden panel.
- A recorded release is never modified by this view.

### 4. Severity mapping

V1 uses a conservative mapping and documents it in the UI:

- existing release blocker → `blocker`;
- existing review-required finding → `review`;
- unassessed or informational manufacturing finding → `info`.

The panel does not turn an `info` item into a release blocker. It explains, and the existing release
gate remains authoritative.

## Tests (written first)

- A missing item returns `null`; an item with no cabinets still returns an empty review.
- Effective values show catalogue/company/item-override/manual provenance and an unresolved missing
  catalogue version without inventing a default.
- Findings keep stable ids across reorder and identical reruns; changing the scene changes only the
  affected review.
- Each finding maps to a valid editor target; a detached part does not disappear from the review.
- Impact lists use stable part/label/operation ids from the same derived records as the packet.
- UI renders grouped findings, counts, empty state and navigation actions without marking dirty.
- Opening the review of a recorded release does not change release entries, receipts or snapshots.

## Decisions (confirmed 2026-12-15)

1. V1 covers one selected joinery item. Multi-item/run review is a later slice.
2. The panel is read-only and links to the existing editors; it never edits setup values itself.
3. V1 aggregates only existing checks, derivations and provenance; new semantic rules are deferred.
4. The panel lives in the cabinet editor area, close to the settings it explains.
