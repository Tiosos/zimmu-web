# Stage 6 exit review

**Date:** 2026-12-10
**Status:** Approved — Stage 6 code exit confirmed by the product owner on 2026-12-10
**Plan:** `../plans/2026-09-29-design-to-manufacturing-architecture.md`, Stage 6
**Exit criterion:** “Production can identify and reproduce exactly the approved revision it received.”

## Verdict

The code-side work for Stage 6 is complete. The recorded release now carries a frozen source, a
frozen `ProjectStructure`, a handoff contract, matching workflow receipts, supersession and
withdrawal history, and a one-click path back to an editable copy of the approved revision.

Two things remain outside this repository:

- Shop-floor review of the production packet with real participants.
- Real workflow transport/authentication and signature verification. The contract and receipts are
  inspectable and structurally validated, but authenticity is explicitly deferred.

Item 2 of the Stage 6.4 test list depends on representative production data; automated coverage
below proves the report/check machinery, not every possible real-world mismatch.

## Test matrix

| Stage 6.4 case                                               | Status                      | Evidence                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------ | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorised release                                           | Done (with product caveat)  | `ProductionReleaseGateRecording.test.tsx`: blocked assessment offers no recording; review-required release requires a typed name and acknowledgement. `releases.test.ts`: records revision, self-declared releaser and time. Releaser identity remains self-declared, as agreed.                                              |
| Mismatched quantity / dimension / material / edge / hardware | Partial / needs real sample | `ManufacturingReadiness.test.tsx` covers shared review counts, drilling cut ownership, material-library linkage, drawings/cutlist agreement and export of the same findings. `ProductionPacketVerifier.test.tsx` covers local packet checks. A representative packet with every mismatch class still needs shop-floor review. |
| Correction and recheck                                       | Done                        | `ProductionReleaseGateRecording.test.tsx`: acknowledgment clears on reassessment; recording is offered again after a successful record. `ProductionPacketVerifier.test.tsx`: a later upload supersedes a stale result.                                                                                                        |
| Failed validation                                            | Done                        | `ProductionPacketVerifier.test.tsx`: read errors, oversized files and post-close results. `workflowHandoff.test.ts`: blocked assessment, packet/source mismatch, missing root id and tampered project snapshot are refused.                                                                                                   |
| Lost acknowledgement / retry                                 | Done locally                | `workflowHandoff.test.ts`: contract id stays stable across repeated exports. `releases.test.ts`: duplicate receipts and older acknowledgements are idempotent no-ops; rejected registrations remain retryable. Transport-level redelivery is outside this stage's inspectable-contract scope.                                 |
| Repeated export                                              | Done                        | `workflowHandoff.test.ts`: “keeps contractId stable across repeated exports but changes it for a new packet”. `ProductionReleaseGateRecording.test.tsx`: export attaches the same contract and hashed project snapshot to the recorded release.                                                                               |
| Edit after release                                           | Done                        | `ProductionReleaseGateRecording.test.tsx`: model-change message and no record button when live source differs. `releases.test.ts`: refuses a source no longer matching the packet manifest. `ReleaseSourceComparison.test.tsx`: reviews a frozen snapshot against the live design.                                            |
| New revision                                                 | Done                        | `releases.test.ts`: revision numbering with gaps, refusal of an unchanged newest source, A → B → A handling and release-count limit. Handoff changes contract id for a new packet.                                                                                                                                            |
| Withdrawal                                                   | Done                        | `releases.test.ts`: current fallback, no-current case, reactivation by a later acknowledgement, duplicate/older withdrawal no-ops, mismatch/corruption refusals. `ReleaseList.test.tsx`: withdrawn status and withdrawal import.                                                                                              |
| Old release reproduction                                     | Done                        | `releaseSnapshot.test.ts`: exact scene/libraries/project/name restoration, hash verification, original-handoff fallback and malformed-source refusal. `ReleaseList.test.tsx`: “Open snapshot as copy” and success message.                                                                                                    |

## Exit-criterion evidence

1. **Identify** — `contractId` binds project id to packet digest; receipt/withdrawal messages must
   match both. `deriveWorkflowStatuses` exposes exactly one current release, chosen by matching
   acknowledgement time rather than file-local revision.
2. **Reproduce** — the release stores the exact source text and a hashed `projectSnapshot`.
   `openReleaseSnapshot` rebuilds an editable copy with the original id/name/items/JIDs/cutlist
   groups and no inherited approval state. The packet can be checked independently with
   `ProductionPacketVerifier`.
3. **Audit** — revisions, self-declared identity/time, registered/acknowledged/rejected receipts,
   withdrawal and reactivation are retained in the `.zimmu` file. Corrupted or unreadable entries
   never become current.

## Deliberate non-goals and residual risks

- Receipt and withdrawal validators check structure only; there is no signature or transport
  authentication. A forged local JSON can claim a status.
- Releaser identity is self-declared; the workflow's identity is only represented in receipt
  fields.
- Opening a frozen snapshot creates an editable copy with no release history. It does not restore
  approval status, and the copy must be saved as a new file.
- The global material/hardware libraries are restored from the frozen capture when opening a copy;
  entries outside the capture are removed. This is intentional for reproducibility but should be
  called out to users.
- Stage 7 (machine-specific output) is still blocked on real equipment, tooling, formats and
  coordinate/origin rules.

## Verification performed

- `pnpm typecheck`, `pnpm lint`, `pnpm check:file-casing`, `pnpm build` — all clean.
- `pnpm test` — 265 files, 4689 passed, 10 skipped.
- `pnpm test:e2e` — 132 passed, 0 failed.

## Decisions (confirmed 2026-12-10)

1. Stage 6 code exit is confirmed. The mismatch/shop-floor matrix item remains an external
   validation task.
2. The next investment is a shop-floor packet review: prepare a real production packet check
   checklist and demo script for quantity, dimension, material, edge and hardware verification.
   Stage 7 discovery comes after that review.
