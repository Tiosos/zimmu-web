# Setup Review targeted navigation

**Date:** 2026-12-15
**Status:** Approved (all four decisions confirmed by the product owner on 2026-12-15)
**Predecessor:** `2026-12-15-cabinet-setup-review-design.md`

## Problem

Cabinet Setup Review v1 opens the right editor tab for a finding, but it does not select the part or
component the finding refers to. A user still has to find the affected object manually, which is
the main reason the review exists.

## Goal

Make a finding actionable without making the review editable:

- carry the finding’s target identity from the pure model into the UI callback;
- open the correct editor and select the target part or component when possible;
- handle multiple targets and stale targets explicitly;
- keep the panel read-only and preserve file state.

## Scope

In:

- `CabinetSetupFinding.targets` gains an explicit selection kind.
- `CabinetSetupReviewPanel` passes the chosen target with the editor.
- `App` opens the tab and selects the target in the scene/selection state.
- Empty, missing and multi-target cases are explained in the UI.
- Tests for data, UI callback and navigation.

Out:

- Inline edits from the panel.
- New findings or new setup rules.
- Run/whole-project review.
- A separate focus mechanism inside each editor beyond the existing selection state.
- Changes to releases, packet exports or workflow state.

## Recommended design

### 1. Target identity

Extend `CabinetSetupFinding.targets`:

```ts
targets: {
  id: string
  label: string
  selection: {
    kind: 'part' | 'component'
    id: string
  }
  cabinetId: string | null
  parentId: string | null
}
;[]
```

The pure function must populate `selection` from the source finding rather than infer kind from the
id prefix. Manufacturing findings always use `part`; production findings use the existing
`target.selection.kind`.

### 2. Panel callback

Replace:

```ts
onOpenEditor?: (editor: SetupEditor) => void
```

with:

```ts
onOpenEditor?: (
  editor: SetupEditor,
  target: { kind: 'part' | 'component'; id: string } | undefined,
) => void
```

Behaviour:

- Label becomes **Open in `<editor>`**, not “Fix in…”, because the review does not fix anything.
- With one target, pass it automatically.
- With several targets, pass the first target and show “N targets · opens the first”.
- With no target, pass `undefined` and open only the editor.

### 3. App navigation

`openSetupEditor(editor, target)` keeps the existing tab mapping:

- `layout`, `construction`, `fronts`, `interiors`, `materials`, `hardware`, `appliances`,
  `services` → Cabinet Editor perspective and the mapped tab.
- `worktops` → Layout tab.
- `readiness` → Manufacturing Readiness perspective.

When a target is present and a selection-capable editor is open, call `onSelect(target)`. This is
the same `Selection` object the scene tree and viewport use, so no parallel selection state is
introduced. If the target no longer exists in the scene, the editor still opens; selection is
skipped and a status message says the target is no longer in this revision.

### 4. File state

The panel and navigation must not mark the file dirty. Selection changes are view state only. If a
known target is missing because the scene changed, the review should be recomputed from the current
scene on the next render and the stale action should disappear.

## Tests (written first)

- Pure function preserves `selection.kind` for manufacturing and production findings.
- Stable finding ids do not change when only the target label changes.
- Panel passes the single target, the first of several targets, or `undefined` for none.
- Panel shows “Open in …” and the multi-target hint; it never shows a “Fix” action.
- App navigation opens the mapped tab and calls selection with the exact target object.
- A stale target opens the tab without selection and shows the missing-target status.
- No test observes a dirty flag change caused by review navigation.

## Decisions (confirmed 2026-12-15)

1. With multiple targets, open the first target automatically and show “N targets · opens the first”.
2. Selection covers parts and components using the existing `Selection` state; readiness-report focus
   stays out of this slice.
3. A stale target still opens the mapped editor; selection is skipped and a status explains that the
   target is no longer in this revision.
4. The action is labelled “Open in …”.
