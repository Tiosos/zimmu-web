# `.zimmu` contract hardening — design

**Date:** 2026-12-04
**Status:** Approved for planning (all three decisions resolved by the product owner on 2026-12-04)
**Size:** small change — one boundary validator, version-aware recovery rules, tests; no format bump
**Scope:** engineering hardening, second of two items (A: failure containment shipped in PR #182)

## Intent and why

The A2 failure-containment work makes a render or chunk failure survivable, and its shell fallback
offers a `.zimmu` recovery snapshot of the in-memory file. That is only useful if the file contract
is trustworthy: the snapshot must parse back into the scene and project it came from.

Today `parseFile` is a three-stage path: `validateLegacyFileInput` proves the shapes migration code
reads, dozens of migration/defaulting rules repair historical omissions, and `validateCurrentFile`
asserts the current model. The last stage checks part geometry, project structure, anchors and a few
component fields, but **it does not check the required fields of `CarcaseParams`**. The migration
code reaches them through `base.params as unknown as { ... }`, and `CLAUDE.md` already records the
consequence: adding a required `CarcaseParams` field will still compile while producing objects that
lack it, and the failure only appears when the generator dereferences the missing field.

The goal is to make the current-file contract explicit and mechanically checked, without breaking
the legacy migrations, the forward-compatible "newer version" path, or the recovery snapshot.

## Goals

- Every `ZimmuFile` handed to callers satisfies the current `CarcaseParams` shape at runtime.
- Adding a required field to `CarcaseParams` fails `tsc` until the file-boundary field table is
  updated — no more silent parser regression.
- A current-version file that violates the contract produces a path-aware error that reaches
  `fileError`; it is never accepted with `undefined` in a required field.
- `recoverySnapshot()` round-trips: its text parses back to the current scene, project, name,
  camera and version, without changing the dirty flag.
- Legacy and future-version files keep their documented repair/best-effort behaviour.

## Non-goals

- No bump of `FILE_FORMAT_VERSION` (43). Nothing on disk changes; only validation and error policy.
- No new schema dependency (no Zod/Ajv). The existing hand-written validators stay the source of truth.
- No change to `.zimmu` generation, `serialize()`, the File System Access flow, or IndexedDB.
- No semantic cabinet validation in the file boundary. `carcaseValidation.validateCarcaseParams`
  resolves material thicknesses and assumes a typed input; it stays in the editing/generator path.
- No crash autosave, global error handler or telemetry — those remain outside A2/B scope.

## Constraints

- `validateLegacyFileInput` intentionally tolerates fields added by later versions; tightening it
  would break old files and newer-version best-effort parsing.
- Unknown extra fields are currently preserved by object spread in `parseFile`. That is the
  forward-compatibility mechanism and must not be replaced with a whitelist that drops them.
- Material names may be absent from the local library at open time; a non-empty name is a valid
  contract, resolution failure is a separate, recoverable UI concern.
- `parseFile` is synchronous and runs on file open (and in tests). Validators must stay total: no
  throws other than `ZimmuFileValidationError` with a path.

## Approaches considered

- **B1 — rely on TypeScript plus the existing final assertion.** Rejected: `CLAUDE.md` documents
  exactly this blind spot; `as unknown as` casts erase the type at the boundary.
- **B2 — introduce a schema library and generate types from it.** Rejected: adds a dependency and
  would rewrite 949 lines of validators whose legacy tolerance is already pinned by tests.
- **B3 — explicit, compile-time-complete field table + runtime validator (chosen).** A
  `Record<keyof CarcaseParams, ...>` table makes a new required field a compile error, and one
  runtime validator turns JSON into a checked `CarcaseParams` while preserving unknown extra keys.

## Design

### 1. Current file contract (documented in this design, enforced in code)

| Part | Required | Optional / rules |
| --- | --- | --- |
| Envelope | `version: number` (integer), `name`, `appVersion`, `createdAt`, `updatedAt`, `units: 'mm'`, `camera.position/target`, `scene` | `project`, `releases` |
| Scene | `parts[]`, `materials{}`, `hardware[]`, `joints[]`, `components[]` | `stockPlan`, `grainMatches`, `openingMotion`, `installations`, `applianceBays`, `companyCatalogues`, `cabinetRules` |
| Component | `id`, `label`, `position`, `rotation`, `parentId \| null`, `visible` | carcase: `params`; drawer: `params` + `sectionId`; faceFrame: `driven`; anchor target must be live |
| `CarcaseParams` | `width`, `height`, `depth` finite > 0; `carcaseMaterial`, `backMaterial`, `frontMaterial`, `frameMaterial` non-empty strings; `hasTop` boolean; `backMode`, `baseMode`, `frontMount`, `jointMethod` supported enums; `toeKickHeight`, `toeKickSetback`, `frontReveal` finite ≥ 0; `section` valid tree | `slopedTop`, `frame`, `edgeMaterial` validated when present; empty `edgeMaterial` is the documented "no banding" value |
| Project (when present) | `id`, non-empty `areas` → `rooms` → `items`, unique IDs, references to live components | room `geometry`, site levels, services and their nested rules are already validated |
| Whole file | unique part/component IDs, live `parentId`/`anchor.to`, acyclic components after repair | `parts[].parentId` may be `null` |

### 2. `src/scene/fileValidation.ts` — new boundary validator

Add:

```ts
export function validateFileCarcaseParams(value: unknown, path: string): CarcaseParams
```

- Name it distinctly: `carcaseValidation.ts` already exports a semantic `validateCarcaseParams`,
  which takes a typed `CarcaseParams` and a thickness resolver and must not be used on raw JSON.
- Back it with a compile-time-complete rule table:

```ts
const CARCASE_PARAM_RULES: Record<keyof CarcaseParams, (value: unknown, path: string) => unknown> = { /* … */ }
```

  Adding a required field to `CarcaseParams` without adding a rule is a `tsc` error. A test using a
  fixture that includes every optional field asserts the rule keys and the fixture keys match.
- Validate only shape and domain: numbers finite and in range, booleans, enum membership, non-empty
  material slot names, `section` via the existing section validator, and optional recipe shapes via
  the existing `slopedTopError` / frame helpers. Do not resolve materials or regenerate parts.
- Return a new object that spreads all original keys (so unknown future fields survive) but replaces
  validated fields with their typed values. Unknown keys are preserved, not validated or dropped.
- Call it from `validateCurrentFile` for every `component.kind === 'carcase'`, replacing
  `component.params` with the returned value. Remove the local `as { edgeMaterial?: unknown }` cast;
  `edgeMaterial` is covered by the rule table.

### 3. `src/scene/useFile.ts` — version-aware recovery in `parseFile`

The migration branch already demotes a carcase with no `params` to a group. Extend that rule to a
carcase whose params fail `validateFileCarcaseParams`, with policy by version:

| File version | Invalid carcase params |
| --- | --- |
| `version === FILE_FORMAT_VERSION` | Throw `ZimmuFileValidationError` at `file.scene.components[i].params.<field>`. A file claiming the current format must not contain a shape this app cannot read. |
| `version < FILE_FORMAT_VERSION` | Demote to a group with a warning, keeping id, label, placement and children. No destructive defaults are invented. |
| `version > FILE_FORMAT_VERSION` | Keep best-effort parsing: demote with a warning, because a future format may legitimately use a different shape. |

This is applied after the existing migration/defaulting block and before `breakComponentCycles`
and `validateCurrentFile`. It does not change how missing *legacy* fields are defaulted; it only
catches a resulting object that is still not a valid current `CarcaseParams`.

### 4. `src/scene/useFile.ts` — surface the validation path

`openFile` currently catches every parse error and shows `Could not read file — invalid format`.
When the thrown error is a `ZimmuFileValidationError`, show its message (which already carries the
path) prefixed with `Could not read file — `. Other errors keep the generic message. The startup
IndexedDB reopen stays silent and continues to fall back to a fresh scene, as designed.

### 5. No format bump

`FILE_FORMAT_VERSION` stays 43: required fields are not changing, only the guarantee that a file
claiming v43 actually has them. Recovery snapshots written by A2 are already v43 and valid; no
migration or compatibility shim is needed.

## Test plan

Unit (Vitest, no new dependency):

- `fileValidation.test.ts`:
  - One case per required `CarcaseParams` field: missing or wrong type produces a path-aware error.
  - Supported enum values pass; unsupported values fail with the field path.
  - Optional fields pass when absent and are validated when present.
  - Unknown extra keys survive `validateFileCarcaseParams`.
  - The rule-table keys exactly match a fixture containing every `CarcaseParams` key.
- `useFile.test.ts`:
  - Current-version carcase missing `jointMethod` → `parseFile` throws with the params path.
  - Same input at an older version → demoted to a group with a warning.
  - Same input at a newer version → demoted to a group with a warning; other future fields still survive.
  - `parseFile(JSON.stringify(parseFile(text)))` deep-equals the first parse for a current file.
  - `recoverySnapshot()` text parses back to the same scene/project/name/camera/version, and
    `isDirty` is unchanged (extend the A2 test rather than duplicating it).
  - `openFile` with a mocked invalid file handle sets a `fileError` containing the failing path.
  - Existing legacy migration tests must remain green unchanged.

No browser test is required: `parseFile` and `recoverySnapshot()` are pure, and both are already
exercised through the hook. The A2 e2e still covers the download action itself.

Full suite must stay green: `pnpm typecheck && pnpm lint && pnpm check:file-casing && pnpm test`
and the full Playwright suite.

## Risks and edge cases

- Stricter current-version validation will reject hand-edited v43 files that were previously
  accepted with `undefined` fields. That is the intended contract; the path-aware error makes the
  cause actionable instead of deferring a crash to the generator.
- Do not validate material names against the library. A file may legitimately reference a material
  the current machine has never seen; thickness resolution handles that at edit time.
- Demoting a legacy carcase with invalid params to a group loses regeneration but keeps the label,
  placement and child boards — the same trade the parser already makes for a carcase with no params.
- `validateCurrentFile` runs on every open, not on every keystroke, so the extra checks have no
  interactive cost.
- If a future change adds a required `CarcaseParams` field, the rule table forces a validator rule;
  the migration block must still supply a historical default. The round-trip test catches a
  mismatch because a newly written v43 file would fail to parse.

## Decisions (resolved 2026-12-04)

1. **Current-version invalid params:** reject with a path-aware error. A corrupt v43 file is
   reported as corrupt; legacy and future versions still demote to a group.
2. **Error detail:** show the full `file.scene.components[i].params.<field>` path in `fileError`.
   Non-validation errors keep the generic message.
3. **Format version:** no bump. `FILE_FORMAT_VERSION` stays 43 because the on-disk shape is unchanged.

## What is left to the builder

- The mechanical validator and rule table, with the exact messages and section/frame helper calls.
- Wiring the version-aware demotion into the existing carcase migration branch without changing
  legacy default order.
- The test additions listed above, then a feature branch, full verification and PR.
