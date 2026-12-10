# Shop-floor review kit: preparation and export steps

**Date:** 2026-12-11
**Status:** Ready to use
**Purpose:** Produce an immutable review kit from a selected project: `.zimmu`, production packet ZIP, release record, handoff JSON, verification report and matching SHA-256 values.
**Run before:** `2026-12-10-shop-floor-packet-review.md`

This is a preparation procedure. Do not edit the selected project after step 3; any edit changes
the live source and makes the packet unreleasable until it is regenerated.

## 1. Choose and freeze the representative project

Use a project with a complete cabinet: quantity, dimensions, materials, edge banding, hardware and
labels that can be checked against a drawing, cutlist and physical sample.

Create a review folder:

```text
review-kit/
  01-project/
  02-packet/
  03-release/
  04-handoff/
  05-evidence/
```

Record:

| Field                     | Value |
| ------------------------- | ----- |
| Project name              |       |
| Project id (`project.id`) |       |
| Representative item / JID |       |
| Expected cutlist number   |       |
| Review date               |       |
| Release owner             |       |

In Zimmu, **Save As** the project into `01-project/<project>-review.zimmu`. Work from this copy for
the whole review.

## 2. Export the production packet

1. Open Manufacturing Readiness for the selected project.
2. Resolve blockers and review findings that would change the sample. The packet export itself
   remains available while correcting blockers, but the review must use a release-ready packet.
3. Click **Export production packet**.
4. Save the ZIP into `02-packet/production-packet-<digest-prefix>.zip`. Do not rename it after
   hashing.
5. Keep the generated drawings, cutlist and labels from the same packet for the shop-floor table.

## 3. Verify the packet locally

1. Open the production packet verifier.
2. Under **Production packet ZIP**, select the ZIP from `02-packet`.
3. Wait for **Integrity checks passed**. If the result is failed or incomplete, stop and regenerate
   the packet.
4. Click **Download verification report** and save it to `05-evidence/production-packet-integrity.json`.

Record:

| Field                        | Value                        |
| ---------------------------- | ---------------------------- |
| Verifier result              | passed / failed / incomplete |
| Files checked                |                              |
| Operation references checked |                              |
| Verification report path     |                              |

## 4. Record the release from that exact packet

The release gate is shown below the verifier result once a packet has been loaded.

1. Set **Release context**:
   - **Initial release — no predecessor** for the first kit; or
   - **Revision of an earlier packet** and select the earlier packet ZIP plus its saved revision
     review JSON.
2. Click **Assess production release**.
3. Confirm the displayed **Packet SHA-256** and copy it into the table below.
4. If the status is **Release blocked**, go back to the project, fix the blocker and regenerate the
   packet from step 2.
5. If the status is **Release review required**, review every open item and tick the acknowledgement
   checkbox.
6. Type the `Released by` name. This is self-declared and must be the person performing the release.
7. Click **Record release**.
8. Click **Download release record** and save it to
   `03-release/production-release-<digest-prefix>.json`.
9. Save the `.zimmu` file again so the recorded release is persisted.

| Field                    | Value |
| ------------------------ | ----- |
| Release revision         |       |
| Release id               |       |
| Released by              |       |
| Released at              |       |
| Packet SHA-256 from gate |       |
| Release record path      |       |
| `.zimmu` path after save |       |

## 5. Export the handoff contract

1. In the release gate, find **Workflow handoff contract**.
2. Under **Recorded release**, choose the release created in step 4.
3. Click **Export handoff contract**.
4. Save the JSON into `04-handoff/handoff-<digest-prefix>.json`.
5. If the app was reloaded before export, select the previously exported handoff JSON in
   **Original handoff JSON (required after reload)**; the export must re-use the same contract id.

Record:

| Field                    | Value |
| ------------------------ | ----- |
| Handoff JSON path        |       |
| `contractId`             |       |
| `release.id`             |       |
| `release.revision`       |       |
| `release.packetSha256`   |       |
| `packet.sha256`          |       |
| `projectSnapshot.sha256` |       |

## 6. Check that every digest agrees

`packetSha256` is the SHA-256 of the ZIP bytes. Compute it independently:

```powershell
$zip = Resolve-Path .\02-packet\production-packet-*.zip
(Get-FileHash $zip -Algorithm SHA256).Hash.ToLowerInvariant()
```

Read the handoff values:

```powershell
node -e "const fs=require('fs');const h=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));console.log(JSON.stringify({contractId:h.contractId,releaseId:h.release.id,revision:h.release.revision,packetSha256:h.release.packetSha256,zipBytes:h.packet.bytes,projectSnapshotSha256:h.projectSnapshot.sha256},null,2))" .\04-handoff\handoff-<digest-prefix>.json
```

Compare:

| Source                             | SHA-256 | Matches ZIP? |
| ---------------------------------- | ------- | ------------ |
| `Get-FileHash` of ZIP              |         | reference    |
| Release gate display               |         |              |
| Release record JSON `packetSha256` |         |              |
| Handoff `release.packetSha256`     |         |              |
| Handoff `packet.sha256`            |         |              |

All values must match case-insensitively. If any value differs, stop: the kit is not tied to one
approved packet.

## 7. Kit acceptance checks

| #   | Check                                                                 | Pass / Fail |
| --- | --------------------------------------------------------------------- | ----------- |
| 7.1 | `01-project` contains the `.zimmu` saved after recording the release. |             |
| 7.2 | `02-packet` contains exactly one ZIP used by the release.             |             |
| 7.3 | Verifier report is passed and saved in `05-evidence`.                 |             |
| 7.4 | Release record JSON is saved in `03-release`.                         |             |
| 7.5 | Handoff JSON is saved in `04-handoff`.                                |             |
| 7.6 | All five digest sources in section 6 agree.                           |             |
| 7.7 | Drawings, cutlist and labels came from the same packet.               |             |
| 7.8 | No edit was made to the project after the release was recorded.       |             |

If all checks pass, hand the kit to the shop-floor reviewer and run
`2026-12-10-shop-floor-packet-review.md`.
