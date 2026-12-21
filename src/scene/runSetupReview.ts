import type { MaterialDef, Scene } from './types'
import type { ProjectStructure } from './projectStructure'
import { reviewCabinetSetup, type CabinetSetupFinding } from './cabinetSetupReview'

export interface RunSetupFinding extends CabinetSetupFinding {
  affectedItemIds: string[]
  occurrences: number
}

export interface RunSetupReview {
  runId: string
  memberIds: string[]
  itemIds: string[]
  itemNames: string[]
  findings: RunSetupFinding[]
  impact: {
    cutlistRows: string[]
    labels: string[]
    bomLines: string[]
    operations: string[]
    drawings: string[]
    itemCount: number
  }
  warnings: string[]
}

const union = (values: string[]): string[] => [...new Set(values)].sort()

/**
 * Aggregates per-item setup reviews for one run. The run boundaries come from the caller's
 * `runsOf` result; this function does not invent a second definition of a run.
 */
export function reviewRunSetup(input: {
  scene: Scene
  project: ProjectStructure
  memberIds: string[]
  materialLibrary?: Record<string, MaterialDef>
}): RunSetupReview | null {
  const members = union(input.memberIds)
  const carcaseIds = new Set(
    input.scene.components
      .filter((component) => component.kind === 'carcase')
      .map((component) => component.id),
  )
  const matchingMembers = members.filter((id) => carcaseIds.has(id))
  if (matchingMembers.length === 0) return null

  const items = input.project.areas.flatMap((area) => area.rooms).flatMap((room) => room.items)
  const memberSet = new Set(matchingMembers)
  const contributing = items.filter((item) =>
    item.rootComponentIds.some((rootId) => memberSet.has(rootId)),
  )
  const warnings: string[] = []
  if (contributing.length === 0)
    warnings.push('This run has no matching joinery item in the project structure.')

  const merged = new Map<string, RunSetupFinding>()
  const impact = {
    cutlistRows: [] as string[],
    labels: [] as string[],
    bomLines: [] as string[],
    operations: [] as string[],
    drawings: [] as string[],
  }

  for (const item of contributing) {
    const review = reviewCabinetSetup({
      scene: input.scene,
      project: input.project,
      itemId: item.id,
      materialLibrary: input.materialLibrary,
    })
    if (review === null) continue
    for (const finding of review.findings) {
      const existing = merged.get(finding.id)
      if (existing === undefined) {
        merged.set(finding.id, {
          ...finding,
          targets: [...finding.targets],
          affectedItemIds: [item.id],
          occurrences: 1,
        })
      } else {
        existing.affectedItemIds = union([...existing.affectedItemIds, item.id])
        existing.occurrences += 1
      }
    }
    impact.cutlistRows.push(...review.impact.cutlistRows)
    impact.labels.push(...review.impact.labels)
    impact.bomLines.push(...review.impact.bomLines)
    impact.operations.push(...review.impact.operations)
    impact.drawings.push(...review.impact.drawings)
  }

  const severityOrder: Record<CabinetSetupFinding['severity'], number> = {
    blocker: 0,
    review: 1,
    info: 2,
  }
  const findings = [...merged.values()].sort(
    (a, b) =>
      severityOrder[a.severity] - severityOrder[b.severity] ||
      a.code.localeCompare(b.code) ||
      a.id.localeCompare(b.id),
  )

  return {
    runId: matchingMembers.join('|'),
    memberIds: matchingMembers,
    itemIds: contributing.map((item) => item.id).sort(),
    itemNames: contributing.map((item) => item.name),
    findings,
    impact: {
      cutlistRows: union(impact.cutlistRows),
      labels: union(impact.labels),
      bomLines: union(impact.bomLines),
      operations: union(impact.operations),
      drawings: union(impact.drawings),
      itemCount: contributing.length,
    },
    warnings,
  }
}
