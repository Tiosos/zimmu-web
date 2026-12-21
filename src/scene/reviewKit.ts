import { strToU8, zip } from 'fflate'
import type { ProjectStructure } from './projectStructure'
import { isReadable, sha256Bytes, sha256Hex, type ProductionRelease } from './releases'
import { buildHandoffContract, type HandoffRefusal } from './workflowHandoff'
import { inspectProductionPacket, type PacketIntegrityReport } from '../ui/verifyProductionPacket'

export const REVIEW_KIT_SCHEMA_VERSION = 1 as const

export type ReviewKitRefusal = HandoffRefusal | 'integrity-not-passed' | 'invalid-project-file'

export interface ReviewKitFile {
  path: string
  bytes: number
  sha256: string
}

export interface ReviewKitManifest {
  schemaVersion: 1
  kind: 'review-kit'
  generatedAt: string
  project: { id: string; name: string }
  release: {
    id: string
    revision: number
    releasedBy: string
    releasedAt: string
    packetSha256: string
  }
  contractId: string
  verification: {
    status: PacketIntegrityReport['status']
    checkedFiles: number
    checkedOperations: number
  }
  // The five sources the review-kit guide compares by hand. A built kit only exists when all agree.
  digests: {
    packetZip: string
    releaseInProjectFile: string
    releaseRecord: string
    handoffRelease: string
    handoffPacket: string
  }
  workingSourceMatchesRelease: boolean | null
  files: ReviewKitFile[]
}

export interface BuildReviewKitInput {
  release: ProductionRelease
  packet: Uint8Array
  project: ProjectStructure
  projectFile: string
  fileFormatVersion: number
  appVersion: string
  liveSource?: string
  generatedAt?: Date
}

export type BuildReviewKitResult =
  | { ok: true; bytes: Uint8Array; manifest: ReviewKitManifest }
  | { ok: false; reason: ReviewKitRefusal }

const safeNameOf = (name: string): string => name.replace(/[\\/:*?"<>|]/g, '-') || 'project'

export function reviewKitFilename(projectName: string, revision: number): string {
  return `${safeNameOf(projectName)}-review-kit-r${revision}.zip`
}

const archive = (files: Record<string, Uint8Array>): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    zip(files, { level: 6 }, (error, data) => (error ? reject(error) : resolve(data)))
  })

const refuse = (reason: ReviewKitRefusal): BuildReviewKitResult => ({ ok: false, reason })

// The kit's project file must be the same project and already hold this release, otherwise its
// `.zimmu` and its release record would describe different histories.
function projectFileReleaseSha(
  projectFile: string,
  release: ProductionRelease,
  projectId: string,
): string | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(projectFile)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
  const root = parsed as Record<string, unknown>
  const project = root.project
  if (
    typeof project !== 'object' ||
    project === null ||
    (project as Record<string, unknown>).id !== projectId
  )
    return null
  if (!Array.isArray(root.releases)) return null
  const entry = root.releases.find(
    (item): item is Record<string, unknown> =>
      typeof item === 'object' &&
      item !== null &&
      (item as Record<string, unknown>).id === release.id &&
      (item as Record<string, unknown>).packetSha256 === release.packetSha256,
  )
  return entry ? String(entry.packetSha256).toLowerCase() : null
}

export async function buildReviewKit(input: BuildReviewKitInput): Promise<BuildReviewKitResult> {
  const { release, packet, project } = input
  if (!isReadable(release)) return refuse('unreadable-release')
  const inspected = await inspectProductionPacket(packet)
  if (inspected.integrity.status !== 'passed') return refuse('integrity-not-passed')
  const handoff = await buildHandoffContract({
    release,
    packet,
    project,
    fileFormatVersion: input.fileFormatVersion,
    appVersion: input.appVersion,
    generatedAt: input.generatedAt,
    inspected,
  })
  if (!handoff.ok) return refuse(handoff.reason)
  const contract = handoff.contract
  const projectFileSha = projectFileReleaseSha(input.projectFile, release, project.id)
  if (projectFileSha === null) return refuse('invalid-project-file')

  const packetHash = await sha256Bytes(packet)
  const digest = packetHash.slice(0, 12)
  const name = contract.project.name
  const safe = safeNameOf(name)
  const files: Record<string, Uint8Array> = {
    [`01-project/${safe}-review.zimmu`]: strToU8(input.projectFile),
    [`02-packet/production-packet-${digest}.zip`]: packet,
    [`03-release/production-release-${digest}.json`]: strToU8(
      JSON.stringify(release.assessment, null, 2) + '\n',
    ),
    [`04-handoff/handoff-${digest}.json`]: strToU8(JSON.stringify(contract, null, 2) + '\n'),
    '05-evidence/production-packet-integrity.json': strToU8(
      JSON.stringify(inspected.integrity, null, 2) + '\n',
    ),
  }
  const entries = await Promise.all(
    Object.entries(files).map(async ([path, bytes]) => ({
      path,
      bytes: bytes.byteLength,
      sha256: await sha256Bytes(bytes),
    })),
  )
  const manifest: ReviewKitManifest = {
    schemaVersion: REVIEW_KIT_SCHEMA_VERSION,
    kind: 'review-kit',
    generatedAt: new Date(input.generatedAt ?? new Date()).toISOString(),
    project: { id: contract.project.id, name },
    release: {
      id: release.id,
      revision: release.revision,
      releasedBy: release.releasedBy,
      releasedAt: release.releasedAt,
      packetSha256: packetHash,
    },
    contractId: contract.contractId,
    verification: {
      status: inspected.integrity.status,
      checkedFiles: inspected.integrity.checkedFiles,
      checkedOperations: inspected.integrity.checkedOperations,
    },
    digests: {
      packetZip: packetHash,
      releaseInProjectFile: projectFileSha,
      releaseRecord: release.assessment.packetSha256.toLowerCase(),
      handoffRelease: contract.release.packetSha256.toLowerCase(),
      handoffPacket: contract.packet.sha256.toLowerCase(),
    },
    workingSourceMatchesRelease:
      input.liveSource === undefined
        ? null
        : (await sha256Hex(input.liveSource)) === release.sourceSha256,
    files: entries,
  }
  files['review-kit-manifest.json'] = strToU8(JSON.stringify(manifest, null, 2) + '\n')
  return { ok: true, bytes: await archive(files), manifest }
}
