# Shop-floor review kit export

**Date:** 2026-12-21
**Status:** Implemented
**Predecessors:** `../notes/2026-12-10-shop-floor-packet-review.md`,
`../notes/2026-12-11-shop-floor-review-kit.md`

## Problem

The Stage 6 exit review confirmed the code-side work and named the shop-floor packet review as the
next investment. The 2026-12-11 preparation guide walks a reviewer through six manual steps — Save
As `.zimmu`, export the packet, verify it and download the report, record the release and download
the release record, export the handoff contract, then compare five SHA-256 values by hand — and
assembles the files into a `review-kit/` folder tree. Nothing in the app produces that kit.

## Facts and constraints

- `ProductionPacketVerifier` already holds the packet bytes, runs `verifyProductionPacket`, and
  renders `ProductionReleaseGate`, which records releases and builds handoff contracts.
- `buildHandoffContract` already enforces the packet hash, integrity status, manifest source
  hash, assessment consistency, project snapshot and item references. Reusing it means the kit
  cannot be built for a release the handoff would refuse.
- The current `.zimmu` text is available through `useFile.recoverySnapshot()`, which serializes the
  live envelope including the recorded releases without touching the saved baseline.
- The release record downloaded by the gate is `ProductionReleaseRecord` (`release.assessment`).

## Scope

In: one ZIP for a selected recorded release, containing the 2026-12-11 folder layout plus a
manifest with every file's SHA-256 and the five packet digest sources; a gate button that builds
and downloads it.

Out: changing the packet, release, handoff or verification contracts; executing the shop-floor
review itself; signing or authenticating any artefact.

## Design

`src/scene/reviewKit.ts` — `buildReviewKit(input)`:

1. Inspect the packet once with `inspectProductionPacket`; refuse `integrity-not-passed` unless
   the status is `passed`. The inspection result is passed to `buildHandoffContract` so the PDF
   parsing runs once.
2. Build the handoff contract with `buildHandoffContract`; propagate its refusals.
3. Require the supplied project file text to be a `.zimmu` envelope for the same `project.id`
   that already holds this release `id` with the same `packetSha256`; otherwise refuse
   `invalid-project-file`.
4. Write `01-project/<name>-review.zimmu`, `02-packet/production-packet-<sha12>.zip`,
   `03-release/production-release-<sha12>.json`, `04-handoff/handoff-<sha12>.json`,
   `05-evidence/production-packet-integrity.json`, and `review-kit-manifest.json`.
5. The manifest records the project/release identity, contract id, verification counts, the five
   packet digest sources (all equal by construction), each file's byte length and SHA-256, and
   `workingSourceMatchesRelease` (true/false, or null when no live source was supplied).

`ProductionReleaseGate` gains a **Shop-floor review kit** block under the handoff contract when
`ReleaseHandoffConfig.captureProjectFile` is provided. It reuses the recorded-release select and
the original-handoff-file fallback, downloads `<name>-review-kit-r<revision>.zip`, and warns when
the working project changed after the release was recorded (kit check 7.8). `App.tsx` wires
`captureProjectFile: () => recoverySnapshot().text`.

## Tests

- The kit contains the five files at the documented paths plus the manifest; embedded bytes match
  the inputs; handoff JSON validates; manifest hashes match the zipped entries; all five digest
  sources equal the packet SHA-256.
- `workingSourceMatchesRelease` is true, false and null for matching, changed and absent live
  sources.
- Refusals: integrity not passed, packet hash mismatch, project file without the release, wrong
  project id, invalid JSON.
- Project names with path-hostile characters produce safe file and folder names.
- Gate UI: exports the kit with the release, packet, frozen project and captured project file;
  announces success as a status and refusals as an alert.
