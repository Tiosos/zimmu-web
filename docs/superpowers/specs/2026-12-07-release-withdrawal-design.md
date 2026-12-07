# Workflow release withdrawal

**Date:** 2026-12-07
**Status:** Approved (all four decisions confirmed by the product owner on 2026-12-07)
**Plan:** `../plans/2026-09-29-design-to-manufacturing-architecture.md` (Stage 6.2–6.4)
**Predecessor:** `2026-12-07-workflow-receipt-supersession-design.md`

## Problem

Zimmu can now record a release, export a handoff contract and mark a release current from a
matching workflow acknowledgement. It cannot yet record a **withdrawal**. Stage 6.4 explicitly
lists withdrawal as a case to test, and the architecture requires that the frozen revision and its
receipt history remain auditable. A withdrawal must not delete the release, rewrite the packet or
pretend the release never reached production.

A second deferred item, opening a frozen snapshot as a project copy, is separate and stays out of
this slice.

## Scope

In:

- A workflow-supplied withdrawal message tied to a recorded release's `contractId` and
  `packetSha256`.
- Validation and idempotent storage against `ProductionRelease.handoff`.
- `withdrawn` status derivation, current fallback to the newest remaining acknowledged release,
  and reactivation by a later acknowledgement.
- Import UI in `ReleaseList` and tests.

Out:

- Local user-initiated withdrawal from the CAD file without a workflow message.
- Deleting a release, its snapshot or its receipts.
- Changing packet contents, the release gate or handoff export.
- Transport, authentication and signed messages.
- Opening a withdrawal snapshot as a project copy.

## Design decision (recommended)

Store withdrawal as a separate optional field inside `WorkflowReleaseHandoff`, not as a fifth
status in the existing receipt array:

```ts
interface WorkflowReleaseHandoff {
  contractId: string
  exportedAt: string
  receipts: WorkflowHandoffReceipt[]
  importedAt?: string
  withdrawal?: WorkflowWithdrawalRecord // new, optional
}

interface WorkflowWithdrawalRecord {
  schemaVersion: 1
  kind: 'workflow-handoff-withdrawal'
  contractId: string
  packetSha256: string
  withdrawnAt: string
  withdrawnBy?: string
  reason?: string
  workflowReleaseId?: string
  importedAt?: string
}
```

Why a separate field:

- Existing `WorkflowHandoffReceipt` validators and `handoff.receipt.acceptedStatuses` stay
  unchanged; no receipt schema bump is needed.
- Older builds preserve unknown fields inside a release entry through `readRelease`'s object
  spread, so a withdrawal message cannot silently disappear on a save from an older build.
- A withdrawal is a terminal-ish lifecycle event, not another step in the registration stream;
  keeping it separate makes current/superseded/withdrawn derivation unambiguous.

No `FILE_FORMAT_VERSION` bump: the field is nested in the existing optional `handoff` object.

## Status rules

`WorkflowStatus` gains `withdrawn`.

For readable releases with integrity `ok`, define:

- `latestAck(entry)` — newest `acknowledgedAt` (fallback `registeredAt`) among matching
  acknowledged receipts.
- `withdrawnAt(entry)` — `handoff.withdrawal.withdrawnAt` when its `contractId` and
  `packetSha256` match.
- A release is **withdrawn** when `withdrawnAt` exists and is later than `latestAck`; it is not
  current and not superseded.
- Otherwise the existing rules apply: current is the non-withdrawn release with the newest
  `latestAck`; other acknowledged releases are superseded; registered/rejected/candidate remain as
  before.
- A later acknowledged receipt (`latestAck > withdrawnAt`) reactivates the release. The withdrawal
  record stays in the file as audit history.
- If the current release is withdrawn and no other acknowledged release exists, the project has no
  current release. Zimmu does not fall back to a merely registered or candidate release.
- Corrupted or unreadable releases are never current, even if a withdrawal was imported for them.

## Import rules

`applyWorkflowWithdrawal(releases, input)` is pure and returns the new release array or a refusal:

- `invalid-withdrawal` — the JSON fails `validateHandoffWithdrawal`.
- `not-found` — no readable release has the given id.
- `no-contract` — the release has no exported `handoff`.
- `mismatch` — `contractId` or `packetSha256` does not match the release.
- `corrupted-snapshot` — the entry's integrity check is `corrupted` or `unreadable`.
- `duplicate` / `older-withdrawal` — same message, or an existing newer withdrawal, returns
  `ok: true` with the unchanged array so retries are idempotent.
- Only the newest withdrawal is kept if several valid messages arrive.

`validateHandoffWithdrawal` checks kind, schema version, matching hex digests, valid ISO dates and
optional text fields. Like `validateHandoffReceipt`, it checks structure, not authenticity.

## UI

- `ReleaseList` gains a second local file input per readable release:
  “Import workflow withdrawal for revision N”.
- `Workflow: Withdrawn by workflow — snapshot retained` is shown from `deriveWorkflowStatuses`.
- The existing compare and receipt-import controls stay available. A withdrawn release can still be
  compared with the live project because its snapshot is retained.
- No local “Withdraw” button: withdrawal is workflow-owned, matching the existing decision that
  workflow registration and status are authoritative.

## Tests (written first)

- A withdrawal survives save/reopen; a malformed withdrawal makes only that release unreadable.
- Withdrawing the current release removes current status and falls back to the newest remaining
  acknowledged release; with no other acknowledged release, no release is current.
- A lower revision can become current after a higher revision is withdrawn, because current follows
  acknowledgement time among non-withdrawn releases.
- A later acknowledgement reactivates a withdrawn release while keeping the withdrawal record.
- Duplicate and older withdrawals are no-ops; mismatched contract/packet, missing contract and
  corrupted snapshot refusals are distinct.
- UI shows withdrawn status and the import result, and keeps the compare control for a withdrawn
  snapshot with passing integrity.

## Decisions (confirmed 2026-12-07)

1. Store withdrawal as `handoff.withdrawal`. No receipt schema change; older builds preserve it via
   the existing object spread.
2. Only a workflow-supplied withdrawal message can withdraw a release. Zimmu has no local Withdraw
   action.
3. A later matching acknowledgement reactivates a withdrawn release; the withdrawal record is kept.
4. `ReleaseList` uses a separate withdrawal import input beside the existing receipt input.
