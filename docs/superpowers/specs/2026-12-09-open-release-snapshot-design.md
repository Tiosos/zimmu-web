# Open a frozen release snapshot as a project copy

**Date:** 2026-12-09
**Status:** Approved (all four decisions confirmed by the product owner on 2026-12-09)
**Plan:** `../plans/2026-09-29-design-to-manufacturing-architecture.md` (Stage 6.2–6.4)
**Predecessors:** `2026-12-07-workflow-handoff-contract-design.md`,
`2026-12-07-workflow-receipt-supersession-design.md`,
`2026-12-07-release-withdrawal-design.md`

## Problem

Stage 6's exit condition is that production can identify and reproduce exactly the approved
revision it received. Zimmu can compare a recorded release with the live design and can export the
frozen packet, but it cannot open the frozen revision again as an editable project. The plan lists
“open-snapshot-as-copy” as deferred, and it is now the remaining code-side gap in Stage 6.

## Facts and constraints

- `release.source` is `JSON.stringify({ scene, projectName, hardwareLibrary, materialLibrary })`.
  It restores geometry and libraries but **does not contain `ProjectStructure`** (items, rooms,
  JIDs or cutlist numbers).
- The handoff contract already freezes `projectSnapshot` with a SHA-256. An exported
  `handoff.json` can therefore restore full item identity.
- `ProductionRelease.handoff` is an optional nested object. `readRelease` spreads unknown fields,
  so adding another optional field inside it needs no `FILE_FORMAT_VERSION` bump and survives a
  save from an older build.
- `ReleaseSourceComparison` already proves the snapshot can be decoded for comparison. This slice
  reuses the same validity rules and turns the result into a new editable file session.

## Scope

In:

- Restore a recorded release into a new, unsaved project-copy session.
- Restore full `ProjectStructure` using a frozen, hashed snapshot.
- Keep the original release and its workflow state untouched.
- A UI entry point in the recorded-release list.

Out:

- Opening a frozen snapshot in a second tab or parallel file session.
- Copying workflow state, receipts, withdrawals or release history into the copy.
- Automatically re-registering, re-exporting or republishing the copy.
- Changing packet contents, the release gate, or the handoff contract shape.
- Shop-floor packet review, which needs external participants.

## Recommended design

### 1. Store the project snapshot on the release

Extend `WorkflowReleaseHandoff`:

```ts
interface WorkflowReleaseHandoff {
  contractId: string
  exportedAt: string
  receipts: WorkflowHandoffReceipt[]
  importedAt?: string
  withdrawal?: WorkflowHandoffWithdrawal
  projectSnapshot?: { schemaVersion: 1; json: string; sha256: string } // new
}
```

When `ProductionReleaseGate` successfully exports a contract, `attachWorkflowContract` also stores
the `projectSnapshot` it used. This makes reopening a one-click action for releases exported from
this build onward.

Older releases without `handoff.projectSnapshot` are supported by asking the user to select the
original `handoff.json`; `validateHandoffContract` checks its snapshot hash before the snapshot is
used. A scene-only fallback is not acceptable because it would lose JIDs, Item IDs and cutlist
grouping.

### 2. Pure restoration function

`openReleaseSnapshot(release, projectSnapshotJson)` returns a new `ZimmuFile`-shaped envelope or a
refusal:

- Parse `release.source` into `{ scene, projectName, hardwareLibrary, materialLibrary }` using the
  same strict checks as release recording.
- Parse `projectSnapshotJson` into `ProjectStructure` and validate it with the existing project
  validation rules; verify the stored SHA-256.
- Build an envelope with:
  - current `version` and app version, fresh `createdAt` / `updatedAt`;
  - `name` exactly equal to the frozen `projectName`, so a later packet hashes identically;
  - current camera state, because a camera is not part of the release source;
  - the frozen `scene`, `hardwareLibrary` and `materialLibrary`;
  - the frozen `project` with its original `id`, preserving item/JID/cutlist identity;
  - **no releases**, no receipts and no withdrawal; workflow state belongs to the source file.
- The save-as filename suggests `<projectName>-r<revision>-copy.zimmu`; the internal project name
  remains unchanged.

Refusals: `invalid-source`, `no-snapshot`, `invalid-snapshot`, `invalid-project`.

### 3. Session behaviour

- `useFile.openReleaseCopy(release, projectSnapshotJson)` checks `guardUnsaved()` before replacing
  the current session.
- It clears the file handle and stored baselines, installs the envelope, resets project history,
  selects the first item and sets `isDirty = true`. The copy must be saved as a new file.
- `onFileLoaded` receives the new envelope so the viewport and derived scene state update.
- The original file on disk is never written.

### 4. UI

- `ReleaseList` gains “Open snapshot as copy” for each readable release with integrity `ok`.
- If `release.handoff?.projectSnapshot` exists, the button opens directly after the unsaved guard.
  Otherwise the row shows “Original handoff JSON (required for this release)” and reads the
  snapshot from that file after validating its hash.
- A status message says: “Opened a copy of revision N. The original file is unchanged; save this
  copy as a new file.”
- The workflow status badge in the copy is absent because the copy has no releases.

## Tests (written first)

- A release with `handoff.projectSnapshot` restores exact scene, libraries, projectName, project
  id/items/JIDs/cutlist numbers, has no releases and is dirty with no file handle.
- A tampered snapshot or malformed project snapshot is refused; a release without a snapshot gives
  `no-snapshot`.
- An older release can be opened after selecting a valid original `handoff.json`; a mismatched
  handoff is refused.
- The original file's releases, receipts and withdrawal are unchanged after opening a copy.
- `guardUnsaved()` refuses to replace dirty work until the user confirms.
- UI shows the button, the handoff-upload requirement for older releases, and the success message.

## Decisions (confirmed 2026-12-09)

1. Store `projectSnapshot` inside `release.handoff` when a contract is exported. Older releases can
   still supply the original `handoff.json`.
2. Opening a copy replaces the current single-file session after `guardUnsaved()`.
3. Keep the original `project.id` and `projectName` so identity and source hashing stay reproducible.
4. The copy has no releases, receipts or withdrawal and starts dirty, requiring Save As.
