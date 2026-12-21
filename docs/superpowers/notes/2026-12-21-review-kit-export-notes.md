# Review kit export — implementation notes

**Date:** 2026-12-21
**Spec:** `../specs/2026-12-21-review-kit-export-design.md`

## Decisions

- `buildReviewKit` lives in `src/scene/reviewKit.ts`, beside `workflowHandoff.ts`, and imports the
  UI verifier the same way `workflowHandoff.ts` does. It returns the ZIP bytes plus the manifest
  object so tests and the UI read the same digest values that were written into the archive.
- The packet is inspected once. `BuildHandoffInput` gained an optional `inspected` field so the
  kit builder passes its own `inspectProductionPacket` result into `buildHandoffContract` instead
  of making the PDF checks run twice. Callers that omit it keep the old behaviour.
- Refusal order: `unreadable-release` → `integrity-not-passed` → handoff refusals →
  `invalid-project-file`. Checking integrity before the handoff means a packet that fails local
  verification reports `integrity-not-passed` (the guide's "stop and regenerate" step) instead of
  the handoff's more generic `invalid-manifest`.
- `invalid-project-file` covers every way the supplied `.zimmu` text can disagree with the
  release: invalid JSON, a different `project.id`, no `releases` array, no release with this `id`,
  or the same `id` with a different `packetSha256`. Returning a refusal rather than a manifest
  with disagreeing digests enforces the guide's rule that the kit is only valid when all five
  digest sources match.
- The manifest records the five digest sources as literal values (packet ZIP hash, the release
  entry read back from the project file, the release record's `packetSha256`, the handoff's
  `release.packetSha256` and `packet.sha256`). They are equal by construction on success; the
  manifest is the machine-readable version of the guide's section 6 table, not an extra check.
- `workingSourceMatchesRelease` compares `sha256Hex(liveSource)` with `release.sourceSha256` and
  is `null` when the caller supplies no live source (tests, headless callers). The UI passes
  `recording.captureSource()` and turns `false` into a warning that kit check 7.8 will fail — the
  export still proceeds because the release snapshot itself is frozen and intact.
- The kit's project file is the live envelope text from `useFile.recoverySnapshot()`, which
  already includes the just-recorded release. It is not required that the file was written to
  disk first; acceptance check 7.1 ("contains the `.zimmu` saved after recording the release")
  remains a manual check.
- The **Shop-floor review kit** block is rendered only when
  `ReleaseHandoffConfig.captureProjectFile` is supplied, so existing callers and tests that only
  export handoffs keep their current DOM. It reuses the handoff block's recorded-release select
  and original-handoff-JSON fallback, and resets its message whenever the selection changes.
- `reviewKitFilename` and the internal `01-project/` path share one `safeNameOf` sanitizer so a
  project name with `/`, `:` or similar characters cannot create extra folders in the archive or
  the download name. The manifest keeps the original project name.

## Verification

- New tests: `src/scene/reviewKit.test.ts` (7), three gate tests in
  `src/ui/ProductionReleaseGateRecording.test.tsx`.
- Mutation-tested and restored: the `integrity-not-passed` guard, the `invalid-project-file`
  guard, and the `workingSourceMatchesRelease` comparison — each mutation failed exactly the
  expected test(s).
- `pnpm typecheck`, `pnpm lint`, `pnpm check:file-casing` clean; full `pnpm vitest run
  --testTimeout=20000` result recorded in the workspace log.
