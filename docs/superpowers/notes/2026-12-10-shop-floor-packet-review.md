# Shop-floor packet review checklist and demo script

**Date:** 2026-12-10
**Status:** Ready to run — not yet executed
**Depends on:** `2026-12-10-stage-6-exit-review.md`
**Purpose:** Close the external Stage 6.4 validation item: authorised release, quantity/dimension/material/edge/hardware mismatch, correction/recheck, failed validation, lost acknowledgement/retry, repeated export, edit-after-release, new revision, withdrawal and old release reproduction.

This document is a script for a real review session. It is **not** evidence that the review has
happened. Record the date, participants, packet digest and findings at the end.

## Roles and inputs

- **Release owner** — opens Zimmu, explains the recorded release and drives the demo.
- **Shop-floor reviewer** — checks the packet against drawings, cutlist, labels and the real cabinet/sample.
- **Workflow operator** — supplies the workflow receipt/withdrawal messages, or stands in with agreed sample JSON.

Inputs:

1. A representative `.zimmu` project with at least one recorded release.
2. Its production packet ZIP, exported from that release.
3. Its `handoff.json`, exported after the release was recorded.
4. Printed drawing set, cutlist and labels from the same packet.
5. A physical sample or measured mock-up for the representative cabinet.
6. Sample workflow messages: registered, acknowledged, rejected, withdrawn, and one later acknowledgement for reactivation.
7. Optional mismatch fixture: a deliberately altered copy of the packet or a known wrong sample part.

Record at session start:

- Project / release revision: ********\_\_\_\_********
- Packet SHA-256 from handoff/manifest: ********\_\_\_\_********
- Participants: ********\_\_\_\_********
- Date: ********\_\_\_\_********

## Part A — Identify the approved revision

| #   | Action                                                                               | Expected result                                                                                                                                                                  | Pass / Fail / Notes |
| --- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| A1  | Open the `.zimmu` file and the production release list.                              | Exactly one release is marked **Current per workflow receipt**; older acknowledged releases are superseded; withdrawn releases are shown as withdrawn.                           |                     |
| A2  | Open the recorded release’s handoff contract or the exported `handoff.json`.         | `contractId` ties the project id to the packet digest; project snapshot is present and hashes correctly; frozen project contains the expected Item IDs, JIDs and cutlist groups. |                     |
| A3  | Upload the packet ZIP in the production packet verifier.                             | Local check passes; the report shows stable finding IDs; the report can be downloaded.                                                                                           |                     |
| A4  | Compare the packet digest shown by the verifier with the release record and handoff. | All digests agree. If not, stop: this is not the approved packet.                                                                                                                |                     |

## Part B — Check what production received

| #   | Action                                                                                                             | Expected result                                                                                                        | Pass / Fail / Notes |
| --- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | ------------------- |
| B1  | For each item, compare quantity in cutlist, drawings, labels and physical sample.                                  | Counts agree. Any short/extra part is visible as a finding or sample discrepancy.                                      |                     |
| B2  | Pick three panels: compare width, height, thickness and grain direction across drawing, cutlist, label and sample. | Dimensions and grain agree; tolerances follow the agreed shop rule.                                                    |                     |
| B3  | Compare material name/thickness on drawing, cutlist, label and sample.                                             | Same material; substituted stock is visible and traceable.                                                             |                     |
| B4  | Compare edge banding: which edges, which side, which material, and any no-band edges.                              | All four representations agree.                                                                                        |                     |
| B5  | Compare hardware type, quantity, position and installation side.                                                   | Hardware list and drawing positions agree with the sample. Shared hardware groups are visible in the handoff contract. |                     |
| B6  | Review the readiness findings from the same packet.                                                                | Every mismatch above either appears as a review finding or is explicitly accepted by the reviewer as correct.          |                     |

If a mismatch fixture is available, run B1–B6 against it and expect the gate to block recording and
the verifier/readiness report to expose the inconsistency. Record the fixture digest: ********\_\_\_\_********

## Part C — Correction, recheck and failed validation

| #   | Action                                                                    | Expected result                                                                                                     | Pass / Fail / Notes |
| --- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------- |
| C1  | Fix one sample mismatch in the editable project and regenerate outputs.   | Readiness findings clear for that issue; a new packet can be exported.                                              |                     |
| C2  | Re-export and re-check the corrected packet.                              | Verifier passes; release gate now offers recording for the new source.                                              |                     |
| C3  | Attempt to record the original mismatched packet after the model changed. | Recording is refused; the UI says the model changed since the packet.                                               |                     |
| C4  | Upload a corrupt/truncated ZIP and an oversized file.                     | Verifier reports read failure / size refusal without changing the project.                                          |                     |
| C5  | Export the same release contract twice.                                   | `contractId` stays stable; project snapshot hash stays stable. A different packet produces a different contract id. |                     |

## Part D — Workflow status, retry and withdrawal

| #   | Action                                                      | Expected result                                                                                                                                                       | Pass / Fail / Notes |
| --- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| D1  | Import a registered receipt for a candidate release.        | Status becomes **Registered by workflow**, not current.                                                                                                               |                     |
| D2  | Import a rejected receipt.                                  | Status becomes **Registration rejected — retry available**; retry remains possible.                                                                                   |                     |
| D3  | Import the matching acknowledged receipt.                   | That release becomes current; a lower revision cannot displace it just by being recorded later.                                                                       |                     |
| D4  | Re-import the same receipt and an older acknowledgement.    | No change; duplicate/older messages are no-ops.                                                                                                                       |                     |
| D5  | Import a mismatched packet/contract receipt.                | Refused with a clear mismatch message.                                                                                                                                |                     |
| D6  | Import a withdrawal for the current release.                | Status becomes **Withdrawn by workflow — snapshot retained**; current falls back to the newest remaining acknowledged release, or there is no current if none exists. |                     |
| D7  | Import a later acknowledgement for the withdrawn release.   | Release becomes current again; withdrawal remains in the history.                                                                                                     |                     |
| D8  | Import a receipt with a tampered contract or packet digest. | Refused; no release state changes.                                                                                                                                    |                     |

Reminder for the workshop: receipt validation is structural only. Do not treat a locally typed JSON
as proof of workflow approval; use the real workflow transport once available.

## Part E — Reproduce the approved revision

| #   | Action                                                                                 | Expected result                                                                                                           | Pass / Fail / Notes |
| --- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| E1  | From a readable release, choose **Open snapshot as copy**.                             | After the unsaved guard, the frozen scene, libraries and project structure open in the current session.                   |                     |
| E2  | Inspect project identity in the copy.                                                  | Item IDs, JIDs and cutlist numbers match the handoff contract; project id/name are unchanged.                             |                     |
| E3  | Inspect release state in the copy.                                                     | No releases, receipts or withdrawal are present; the file is dirty and has no file handle.                                |                     |
| E4  | Save the copy as a new file and export a packet.                                       | Source digest matches the original release if no edit was made; after an edit it differs, as expected for a new revision. |                     |
| E5  | For an older release without an embedded snapshot, select the original `handoff.json`. | Snapshot hash is checked and the copy opens; a tampered file is refused.                                                  |                     |
| E6  | Compare the copy against the live design with Release Source Comparison.               | Differences are shown as review findings, not applied automatically.                                                      |                     |

## Demo talk track (short version)

1. “This is the one release production is allowed to use. The workflow receipt, not file order, makes it current.”
2. “The packet passes local verification, and this report is tied to that packet digest.”
3. “Here are the quantity/dimension/material/edge/hardware checks on a real cabinet.”
4. “If any of those disagree, we fix the design, regenerate the packet and recheck; the old packet cannot be recorded.”
5. “If the workflow withdraws the release, we stop using it, but we keep the exact snapshot for audit.”
6. “If we need to reproduce it, we open a copy of the frozen snapshot; approval state never travels with the copy.”

## Exit record

- All Part A items passed: yes / no
- All Part B items passed: yes / no
- All Part C items passed: yes / no
- All Part D items passed: yes / no
- All Part E items passed: yes / no
- Blocking findings: ********\_\_\_\_********
- Aged/open findings and owners: ********\_\_\_\_********
- Decision: Stage 6 external validation accepted / needs follow-up
- Reviewer signatures: ********\_\_\_\_********
