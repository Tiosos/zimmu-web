import { validateLegacyFileInput } from './fileValidation'
import { isReadable, sha256Hex, type ReleaseEntry } from './releases'
import type {
  CameraState,
  HardwareLibraryEntry,
  MaterialDef,
  ZimmuFile,
} from './types'
import type { ProjectStructure } from './projectStructure'

export type OpenSnapshotRefusal =
  | 'invalid-source'
  | 'no-snapshot'
  | 'invalid-snapshot'
  | 'invalid-project'

export type OpenSnapshotResult =
  | {
      ok: true
      envelope: ZimmuFile
      materialLibrary: Record<string, MaterialDef>
      hardwareLibrary: Record<string, HardwareLibraryEntry>
      projectSnapshotJson: string
    }
  | { ok: false; reason: OpenSnapshotRefusal }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const refuse = (reason: OpenSnapshotRefusal): OpenSnapshotResult => ({ ok: false, reason })

/**
 * Rebuilds an editable, unsaved project-copy envelope from one recorded release. The frozen source
 * supplies geometry and libraries; the hashed project snapshot supplies item/JID/cutlist identity.
 */
export async function openReleaseSnapshot(input: {
  release: ReleaseEntry
  camera: CameraState
  fileFormatVersion: number
  appVersion: string
  projectSnapshotJson?: string
  now?: Date
}): Promise<OpenSnapshotResult> {
  const { release } = input
  if (!isReadable(release)) return refuse('invalid-source')
  let source: Record<string, unknown>
  try {
    source = JSON.parse(release.source) as Record<string, unknown>
  } catch {
    return refuse('invalid-source')
  }
  const { scene, projectName, materialLibrary, hardwareLibrary } = source
  if (
    !isRecord(scene) ||
    !isRecord(materialLibrary) ||
    !isRecord(hardwareLibrary) ||
    typeof projectName !== 'string' ||
    projectName.trim() === ''
  )
    return refuse('invalid-source')

  const stored = release.handoff?.projectSnapshot
  if (stored === undefined && input.projectSnapshotJson === undefined) return refuse('no-snapshot')
  const projectSnapshotJson = input.projectSnapshotJson ?? stored?.json
  if (projectSnapshotJson === undefined) return refuse('no-snapshot')
  if (stored !== undefined && (await sha256Hex(projectSnapshotJson)) !== stored.sha256)
    return refuse('invalid-snapshot')
  let project: ProjectStructure
  try {
    project = JSON.parse(projectSnapshotJson) as ProjectStructure
  } catch {
    return refuse('invalid-snapshot')
  }
  if (!isRecord(project) || typeof project.id !== 'string' || !Array.isArray(project.areas))
    return refuse('invalid-snapshot')

  const now = new Date(input.now ?? new Date()).toISOString()
  const envelope: ZimmuFile = {
    version: input.fileFormatVersion,
    name: projectName, // The packet hashes this exact name; do not suffix the copy here.
    appVersion: input.appVersion,
    units: 'mm',
    createdAt: now,
    updatedAt: now,
    camera: input.camera,
    scene: scene as unknown as ZimmuFile['scene'],
    project: project as unknown as ProjectStructure,
  }
  try {
    validateLegacyFileInput(envelope)
  } catch (error) {
    const path = error instanceof Error ? error.message : ''
    return refuse(path.includes('file.project') ? 'invalid-project' : 'invalid-source')
  }
  return {
    ok: true,
    envelope,
    materialLibrary: materialLibrary as Record<string, MaterialDef>,
    hardwareLibrary: hardwareLibrary as Record<string, HardwareLibraryEntry>,
    projectSnapshotJson,
  }
}
