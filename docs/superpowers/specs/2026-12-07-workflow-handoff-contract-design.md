# Workflow handoff contract (inspectable export)

**Date:** 2026-12-07
**Status:** Approved (all four decisions confirmed by the product owner on 2026-12-07)
**Plan:** `../plans/2026-09-29-design-to-manufacturing-architecture.md` (Stage 6.3)
**Predecessor:** `2026-10-14-persisted-release-record-design.md`

## Problem

Stage 6.2 records a release candidate in the `.zimmu` file with a frozen source, `sourceSha256`,
`packetSha256` and an assessment. The workflow system — not Zimmu — owns JIDs, Group/Item IDs,
six-digit cutlist numbers, registration and release status. Production cannot yet receive a
machine-readable description of what Zimmu is handing over, and Zimmu cannot tell whether a
workflow registration refers to the same frozen revision.

Stage 6.3 asks for an **inspectable export contract first**, before choosing transport or
authentication. This slice designs that contract and its validation rules. It does not send
anything anywhere.

## Scope

In:

- A pure builder that turns one recorded release, its packet bytes and the frozen source into a
  versioned `handoff.json`.
- Mapping of project, Group ID, Item ID, JID and externally assigned six-digit cutlist number.
- A stable idempotency key, explicit retry semantics and an expected receipt shape.
- Status semantics: a handoff is a **candidate** until an acknowledged receipt arrives.
- Validation rules and tests, plus a download button while the release packet is available.

Out (later slices / other products):

- Transport, HTTP/MQ endpoints, tokens and Keycloak integration.
- Automatic registration, receipt polling or receipt import UI.
- Persisting receipts or supersession in `.zimmu`.
- Issuing cutlist numbers or changing workflow production status from Zimmu.
- Withdrawal, verified identity, machine-specific files, shop-floor approval.

## Sources of truth

- `ProductionRelease` (`src/scene/releases.ts`): `id`, file-local `revision`, self-declared
  `releasedBy`, `releasedAt`, `packetSha256`, `sourceSha256`, `assessment`, frozen `source`.
- The packet manifest (`src/ui/buildProductionPacket.ts`): `schemaVersion`, `sourceSha256`,
  counts and per-file hashes. `packetSha256` hashes the whole ZIP; the manifest covers the
  captured source.
- `ProjectStructure` (`src/scene/projectStructure.ts`): projects contain rooms, rooms contain
  `JoineryItem`s with `id`, optional `jid`, optional `cutlistNumber`, `rootComponentIds` and
  `rootPartIds`. There is no `groupId` field yet; the approved model says Group ID and Item ID are
  the same internal number for a main Joinery Item.
- The workflow system remains authoritative for registration, status, audit history and all
  externally assigned identifiers. Zimmu only references them.

`release.source` covers the scene, material/hardware libraries and project name, but **not** the
`ProjectStructure`. The builder therefore freezes a `projectSnapshot` string from the live project
at contract build time, hashes it, and derives every project/item ID from that snapshot. On
re-export after reload, the previously exported `handoff.json` supplies the snapshot; the live
project is never silently substituted. Scene and part IDs still come from `release.source`.

## Export shape

```ts
interface WorkflowHandoffContract {
  schemaVersion: 1
  kind: 'workflow-handoff-contract'
  contractId: string // `${project.id}:${packetSha256}`; stable across repeated exports
  generatedAt: string // informational; NOT part of the idempotency key
  status: 'candidate' // never 'current' — the workflow receipt decides that
  release: {
    id: string
    revision: number // file-local, informational only
    releasedBy: string
    identity: 'self-declared'
    releasedAt: string
    packetSha256: string
    sourceSha256: string
    acknowledgedReviewItems: number
    assessment: ProductionReleaseRecord
  }
  packet: {
    filename: string
    bytes: number
    sha256: string // equals release.packetSha256
    manifestSchemaVersion: number
  }
  project: { id: string; name: string }
  projectSnapshot: {
    schemaVersion: 1
    json: string // exact frozen ProjectStructure text
    sha256: string
  }
  items: Array<{
    itemId: string
    groupId: string // item.groupId ?? item.id (no separate field in this slice)
    jid: string | null
    cutlistNumber: string | null
    externalIdStatus: 'assigned' | 'unassigned'
    cabinetIds: string[]
    rootPartIds: string[]
    installationScope: 'per-item'
  }>
  cutlistGroups: Array<{
    cutlistNumber: string
    itemIds: string[]
    productionScope: 'shared'
    installationScope: 'per-item'
  }>
  versions: {
    fileFormatVersion: number
    appVersion: string
    packetManifestSchemaVersion: number
    assessmentSchemaVersion: number
  }
  revision: {
    mode: 'initial' | 'revision'
    previousPacketSha256: string | null
  }
  retry: {
    idempotencyKey: string // same as contractId
    policy: 'reuse-contract-id'
  }
  receipt: {
    schemaVersion: 1
    acceptedStatuses: Array<'registered' | 'acknowledged' | 'rejected'>
    rule: 'current-only-on-matching-acknowledged-receipt'
  }
}
```

Example of the expected receipt shape, declared here but not handled in this slice:

```ts
interface WorkflowHandoffReceipt {
  schemaVersion: 1
  kind: 'workflow-handoff-receipt'
  contractId: string
  packetSha256: string
  status: 'registered' | 'acknowledged' | 'rejected'
  workflowReleaseId?: string
  registeredAt: string
  acknowledgedAt?: string
  acknowledgedBy?: string
  failure?: { code: string; message: string }
}
```

## Rules

1. **Identity.** `contractId = project.id + ':' + packetSha256`. It is deterministic for a frozen
   release, so repeated exports are retries of one handoff, not new revisions. `generatedAt` is
   informational only.
2. **Candidate status.** The contract never says `current`. Workflow receipt status is
   authoritative: `registered` alone is not current; `acknowledged` with matching `contractId` and
   `packetSha256` makes that release current; `rejected` leaves it a candidate and keeps the
   frozen packet for retry.
3. **Cutlist cardinality.** Each Joinery Item has at most one six-digit `cutlistNumber`. One
   cutlist number may group several items in `cutlistGroups`; grouped items share
   `productionScope: 'shared'`, while `installationScope` stays `per-item`. Zimmu never allocates
   or increments a cutlist number.
4. **External IDs.** Missing `jid` or `cutlistNumber` is exported as `null` with
   `externalIdStatus: 'unassigned'` rather than a fabricated value. The workflow system assigns
   them during registration; acknowledgement must carry the assigned values.
5. **Group ID.** For this slice, `groupId = item.id`. A future related-row model can add an
   explicit `groupId` without changing the contract schema version.
6. **Revision chain.** `mode`, `previousPacketSha256` and the assessment's revision block must
   agree. An initial release has `previousPacketSha256: null`; a revision names the packet it
   replaces.
7. **Scope.** Every `cabinetIds` / `rootPartIds` entry must exist in the frozen `release.source`;
   every item/JID/cutlist ID must exist in the frozen `projectSnapshot`. Neither the live scene nor
   the live project is consulted when re-exporting from an existing handoff.
8. **Versions.** Only versions Zimmu actually records are exported. Construction-rule and
   catalogue version fields do not exist in the current file model; inventing them here would be
   false provenance.

## Validation rules

The builder refuses to produce a contract when:

- the release has a blocker assessment, an invalid digest, or `sourceSha256` does not match the
  packet manifest;
- the supplied packet bytes hash to something other than `release.packetSha256`;
- `release.source` cannot be parsed into the expected `{ scene, projectName, ... }` capture;
- `projectSnapshot.sha256` does not match its JSON, or the snapshot cannot be parsed into a
  `ProjectStructure`;
- a `cutlistNumber` is present but not six digits, or an item's referenced cabinet/part is absent
  from the frozen source;
- two items claim different groups for the same cutlist number in a way the contract cannot
  represent (it can represent many items per cutlist, not conflicting production scopes);
- the revision chain contradicts the assessment.

`validateHandoffContract` runs on JSON produced by another build or edited by hand. Unknown fields
are preserved on a save-as-copy but are not trusted. `validateHandoffReceipt` checks the kind,
schema version, matching `contractId`/`packetSha256`, status and required timestamps; it does not
pretend to authenticate the sender.

## File format and code shape

No `.zimmu` change and no `FILE_FORMAT_VERSION` bump. The contract is a standalone JSON file, and
`contractId` is derivable from fields already persisted. Receipt persistence and supersession stay
in a later slice.

- `src/scene/workflowHandoff.ts`: pure `buildHandoffContract(input)`,
  `validateHandoffContract(value)`, `validateHandoffReceipt(value)`. Browser-safe; hashing uses
  the existing `crypto.subtle` helper.
- `src/ui/ProductionReleaseGate.tsx`: export button enabled while the recorded packet is still in
  memory. If the packet is no longer available, the button asks the user to choose the original
  ZIP and verifies its hash before exporting.
- Filename: `<project-name>-handoff-r<revision>.json`, sanitised like recovery downloads.

## Tests (written first)

- Same release and packet produce the same `contractId` across two builds with different
  `generatedAt`; a different packet produces a different key.
- Packet hash mismatch, manifest source mismatch, blocker assessment and malformed frozen source
  each refuse.
- Unassigned `jid` / `cutlistNumber` export as `null` with `externalIdStatus: 'unassigned'`;
  assigned values survive.
- Two items sharing one six-digit cutlist number produce one `cutlistGroup` with two `itemIds` and
  per-item installation scope.
- `groupId` derives from `item.id`; referenced cabinet/part IDs come from the frozen source even
  after the live scene changes.
- Receipt validation: matching `acknowledged` is current, `registered` is not, `rejected` keeps
  candidate, mismatched `contractId`/`packetSha256` refuses.
- No `.zimmu` write or format-version change; save/reopen keeps releases untouched.

## Decisions (confirmed 2026-12-07)

1. Export unassigned IDs as `null` with `externalIdStatus: 'unassigned'`. Zimmu does not block a
   candidate handoff or invent workflow identifiers.
2. Derive `groupId` from `item.id`. No `groupId` field and no `.zimmu` format change in this slice.
3. Declare the receipt schema and current-only-on-acknowledgement rule now; defer receipt import,
   persistence and supersession to a later slice.
4. Export the contract at release time from in-memory packet bytes and the live project; after
   reload, re-select the original ZIP **and** the original `handoff.json`, verify both hashes, and
   reuse its frozen project snapshot.

## Amendment 2026-12-07: project identity is frozen in the contract

Implementation review found that `captureProductionSource` does not include `ProjectStructure`, so
the frozen release source cannot supply JIDs, Item IDs or cutlist grouping. Per product-owner
decision, the handoff contract itself now carries a hashed `projectSnapshot`. This keeps the packet
and `.zimmu` formats unchanged; re-export after reload requires the previously exported
`handoff.json` as well as the packet ZIP. The scene-side IDs remain tied to `release.source`, and
the packet manifest remains the authority for `sourceSha256`.
