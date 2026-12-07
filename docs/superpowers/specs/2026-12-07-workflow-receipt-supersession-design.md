# Workflow receipt acknowledgement and supersession

**Date:** 2026-12-07
**Status:** Approved (all three decisions confirmed by the product owner on 2026-12-07)
**Plan:** `../plans/2026-09-29-design-to-manufacturing-architecture.md` (Stage 6.2–6.4)
**Predecessor:** `2026-12-07-workflow-handoff-contract-design.md`

## Problem

Stage 6.3 now exports an inspectable handoff contract, but a release still stays a candidate
forever: the workflow system cannot tell Zimmu that it registered or acknowledged the handoff,
and Zimmu cannot mark one release as current. Stage 6 requires that workflow acknowledgement
happens before Zimmu marks a release current.

`ReleaseList` currently labels the highest file-local `revision` as “Latest recorded” and every
older release as “Superseded”. That is file history, not workflow status: `revision` is local to one
file lineage and must not decide what production is using.

## Scope

In:

- Store validated workflow receipts against the release they refer to.
- Derive candidate / registered / current / superseded / rejected status from those receipts.
- Import a receipt JSON through the release list.
- Idempotent retry, lost-receipt recovery and supersession rules.
- Tests for corrupted snapshots, duplicate receipts, mismatched receipts and old-release
  reproduction.

Out (later slices / other products):

- Transport, polling, tokens, Keycloak and signed receipts.
- Automatic registration or withdrawal.
- Issuing JIDs, Group/Item IDs or cutlist numbers.
- Changing packet contents, the release gate, or equipment output.
- Treating a self-supplied JSON receipt as cryptographic proof of workflow identity.

## Current facts

- `WorkflowHandoffReceipt` and `validateHandoffReceipt` already exist in
  `src/scene/workflowHandoff.ts`. The validator checks kind, schema version, status and required
  fields; it does not authenticate the sender.
- `contractId = project.id + ':' + packetSha256` is deterministic and is the handoff's idempotency
  key.
- `ProductionRelease` (`src/scene/releases.ts`) is an immutable audit record. `readRelease`
  spreads unknown fields, so older builds preserve fields added inside a release entry on
  save-as-copy; a new top-level file field would be dropped by older builds.
- Dirty tracking compares the releases array by reference, so replacing one entry with a receipt
  marks the file dirty without serialising every release on scene edits.
- `verifyReleases` gives an accidental-corruption result per release; a corrupted snapshot must not
  be presented as the current production revision.

## Data model (recommended)

Add an optional `handoff` object **inside each `ProductionRelease`**:

```ts
interface WorkflowReleaseHandoff {
  contractId: string // `${project.id}:${packetSha256}` at export time
  exportedAt: string
  receipts: WorkflowHandoffReceipt[]
  importedAt?: string // newest successful import, informational
}

interface ProductionRelease {
  // ...existing fields unchanged
  handoff?: WorkflowReleaseHandoff
}
```

`readRelease` validates `handoff` when present (contractId shape, packet match, receipt array, each
receipt via `validateHandoffReceipt`). A malformed `handoff` makes only that release entry
unreadable, preserving the raw entry just like a malformed assessment today.

No `FILE_FORMAT_VERSION` bump: older builds preserve unknown fields inside a release entry through
the existing object spread. A top-level receipt array would need a version bump so older builds open
with save-as-copy only.

## Status rules

Status is derived, never stored, from readable releases with integrity `ok`:

| Derived status | Rule                                                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `current`      | Has an `acknowledged` receipt whose `contractId` and `packetSha256` match, and is the newest such release by `acknowledgedAt` (fallback `registeredAt`). At most one. |
| `superseded`   | Has a matching acknowledged receipt but is not the newest.                                                                                                            |
| `registered`   | Has a matching `registered` receipt and no acknowledged receipt.                                                                                                      |
| `rejected`     | Latest matching receipt is `rejected`; still a candidate, retryable.                                                                                                  |
| `candidate`    | No matching receipt, or receipts exist but none match.                                                                                                                |

If the release's integrity check fails, show “receipt present but snapshot integrity failed” and
never mark it current. `identity` stays `self-declared`; `formalApproval` stays `not-recorded`.
The UI says **current per workflow receipt**, never “approved” or “verified”.

## Import rules

`applyWorkflowReceipt(releases, releaseId, project, receipt, importedAt)` is pure and returns the
new release array or a refusal:

- `invalid-receipt` — `validateHandoffReceipt` rejects the JSON.
- `no-contract` — the target release has no recorded `handoff` (export a contract first).
- `mismatch` — `receipt.contractId !== release.handoff.contractId` or
  `receipt.packetSha256 !== release.packetSha256`.
- `corrupted-snapshot` — integrity for this entry is `corrupted` or `unreadable`.
- `duplicate` — same contractId, packetSha256, status and `registeredAt` already stored; return
  `ok: true` with the unchanged array so retries are idempotent.
- `older-acknowledgement` — an acknowledged receipt newer than this one is already stored; return
  `ok: true` with the unchanged array.
- `release-limit` — more than 100 receipts on one release; keep the newest 100 after validation.

A `rejected` receipt is stored but cannot make a release current. A later `acknowledged` receipt
with the same contractId is allowed and supersedes any earlier registered/rejected state.

## UI

- `ReleaseList` receives `projectId`, `receiptStatuses` and `onImportReceipt`.
- Each readable release row shows the derived workflow status badge plus the existing file-history
  label (“Latest recorded” / “Superseded”); the two meanings stay visually separate.
- An “Import workflow receipt…” button opens a local file picker for one `.json`; the gate parses,
  validates, calls `onImportReceipt` and shows a status/alert message.
- `useFile` exposes `applyReceipt(releaseId, receipt)`, replacing exactly one release entry by
  reference and marking the file dirty, mirroring `recordRelease`'s stale check.
- Exporting a handoff contract stores `contractId` and `exportedAt` on that release before the JSON
  download, so a later receipt can be matched even after reload.

## Tests (written first)

- A `handoff` field survives save/reopen; a malformed `handoff` is preserved as unreadable and does
  not block the file.
- Matching acknowledged receipt makes one release current; a newer acknowledged receipt moves
  current and marks the old one superseded.
- Registered and rejected receipts never make a release current; a later acknowledged receipt does.
- Duplicate receipts and older acknowledgements are no-ops; mismatched contractId/packetSha256 and
  receipts for a release with no exported contract are refused.
- A corrupted snapshot with a matching receipt is labelled integrity failure, not current.
- File-local revision ordering does not affect workflow status: a lower revision with a newer
  acknowledged receipt is current.
- Import marks the file dirty; undo does not change receipts; save/reopen keeps them.
- UI shows both file history and workflow status, and the local import reports success/failure.

## Decisions (confirmed 2026-12-07)

1. Store receipts inside each `ProductionRelease.handoff`. Older builds preserve it through the
   existing `readRelease` object spread, so no `FILE_FORMAT_VERSION` bump is needed.
2. Pick the current release by latest acknowledged receipt time, not by file-local revision.
3. Import receipts from the existing `ReleaseList` rows; the list shows both workflow status and
   file history.
