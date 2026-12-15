import { buildDrawingSheets } from '../geom/drawing'
import { carcaseHardware } from './carcaseHardware'
import { catalogueSources } from './catalogue'
import { effectiveMaterialsOf } from './effectiveMaterials'
import type { ManufacturingFinding } from './manufacturingChecks'
import { manufacturingLabels } from './manufacturingLabels'
import { manufacturingParts, type ManufacturingPart } from './manufacturingPart'
import type { ProductionFinding } from './productionReadiness'
import { createReadinessSnapshot } from './readinessSnapshot'
import type { ProjectStructure } from './projectStructure'
import type { CarcaseParams, MaterialDef, Scene } from './types'

export type SetupEditor =
  | 'layout'
  | 'construction'
  | 'fronts'
  | 'interiors'
  | 'materials'
  | 'hardware'
  | 'worktops'
  | 'appliances'
  | 'services'
  | 'readiness'

export interface SetupTargetSelection {
  kind: 'part' | 'component'
  id: string
}

export interface CabinetSetupFinding {
  id: string
  severity: 'blocker' | 'review' | 'info'
  code: string
  message: string
  targets: {
    id: string
    label: string
    selection: SetupTargetSelection
    cabinetId: string | null
    parentId: string | null
  }[]
  editor: SetupEditor
}

export interface CabinetSetupValue {
  field: string
  value: string
  source: 'company-rule' | 'catalogue' | 'item-override' | 'detached-part' | 'manual' | 'unresolved'
  reference?: string
}

export interface CabinetSetupReview {
  itemId: string
  itemName: string
  cabinetIds: string[]
  effective: CabinetSetupValue[]
  findings: CabinetSetupFinding[]
  impact: {
    cutlistRows: string[]
    labels: string[]
    bomLines: string[]
    operations: string[]
    drawings: string[]
  }
}

const CORE_FIELDS = [
  'width',
  'height',
  'depth',
  'carcaseMaterial',
  'backMaterial',
  'frontMaterial',
  'frameMaterial',
  'edgeMaterial',
  'backMode',
  'baseMode',
  'toeKickHeight',
  'toeKickSetback',
  'frontReveal',
] as const satisfies readonly (keyof CarcaseParams)[]

const BLOCKER_CODES = new Set([
  'stock-unresolved',
  'stock-thickness',
  'stock-use',
  'sheet-size',
  'part-size',
  'thickness-mismatch',
  'cut-size',
  'label-empty',
  'label-duplicate',
  'drilling-bounds',
  'drilling-size',
  'drilling-intersection',
])
const REVIEW_CODES = new Set([
  'edge-stock',
  'drilling-array',
  'drilling-position',
  'drilling-redundant',
  'drilling-overlap-review',
  'drilling-unassessed',
])

const severityFor = (code: string, unassessed = false): CabinetSetupFinding['severity'] => {
  if (BLOCKER_CODES.has(code)) return 'blocker'
  if (REVIEW_CODES.has(code) || code.endsWith('-review')) return 'review'
  return unassessed ? 'info' : 'review'
}

const editorForCode = (code: string): SetupEditor => {
  if (code.startsWith('drilling-')) return 'hardware'
  if (code.startsWith('cut-')) return 'construction'
  if (code.startsWith('stock-') || code === 'edge-stock' || code === 'thickness-mismatch')
    return 'materials'
  if (code.startsWith('label-')) return 'readiness'
  return 'construction'
}

const editorForProduction = (kind: ProductionFinding['kind']): SetupEditor => {
  if (kind === 'material') return 'materials'
  if (kind === 'missing') return 'layout'
  if (kind === 'unassessed') return 'readiness'
  return 'construction'
}

const fieldValue = (value: unknown): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function collectItemIds(
  scene: Scene,
  itemId: string,
  project: ProjectStructure,
): {
  item: NonNullable<ProjectStructure['areas'][number]['rooms'][number]['items'][number]>
  cabinetIds: Set<string>
  partIds: Set<string>
} | null {
  const item = project.areas
    .flatMap((area) => area.rooms)
    .flatMap((room) => room.items)
    .find((entry) => entry.id === itemId)
  if (item === undefined) return null
  const cabinetIds = new Set(item.rootComponentIds)
  const components = [...scene.components]
  let grew = true
  while (grew) {
    grew = false
    for (const component of components) {
      if (
        component.parentId !== null &&
        cabinetIds.has(component.parentId) &&
        !cabinetIds.has(component.id)
      ) {
        cabinetIds.add(component.id)
        grew = true
      }
    }
  }
  const partIds = new Set(item.rootPartIds)
  for (const part of scene.parts) {
    if (part.parentId !== null && cabinetIds.has(part.parentId)) partIds.add(part.id)
  }
  return { item, cabinetIds, partIds }
}

export function setupTargetExists(scene: Scene, target: SetupTargetSelection): boolean {
  return target.kind === 'part'
    ? scene.parts.some((part) => part.id === target.id)
    : scene.components.some((component) => component.id === target.id)
}

function stableId(source: string, code: string, targets: string[]): string {
  const key = `${source}:${code}:${[...targets].sort().join('|')}`
  let hash = 2166136261
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `${source}-${code}-${(hash >>> 0).toString(36)}`
}

/**
 * Read-only aggregation for one joinery item. It reuses the same derivations as the readiness
 * report and packet, and never invents a company or machine rule.
 */
export function reviewCabinetSetup(input: {
  scene: Scene
  project: ProjectStructure
  itemId: string
  materialLibrary?: Record<string, MaterialDef>
}): CabinetSetupReview | null {
  const found = collectItemIds(input.scene, input.itemId, input.project)
  if (found === null) return null
  const { item, cabinetIds, partIds } = found
  const materials = effectiveMaterialsOf(
    structuredClone(input.materialLibrary ?? {}),
    input.scene.materials,
  )
  const records: ManufacturingPart[] = manufacturingParts(
    input.scene.parts.filter((part) => partIds.has(part.id)),
    materials,
    input.scene.components,
  )
  const snapshot = createReadinessSnapshot(
    input.scene,
    input.project.id,
    new Date('2000-01-01T00:00:00.000Z'),
    input.materialLibrary ?? {},
  )
  const findings: CabinetSetupFinding[] = []
  const seen = new Map<string, number>()

  const addFinding = (
    source: string,
    code: string,
    severity: CabinetSetupFinding['severity'],
    message: string,
    targets: CabinetSetupFinding['targets'],
    editor: SetupEditor,
  ) => {
    const base = stableId(
      source,
      code,
      targets.map((target) => target.id),
    )
    const count = (seen.get(base) ?? 0) + 1
    seen.set(base, count)
    findings.push({
      id: count === 1 ? base : `${base}-${count}`,
      severity,
      code,
      message,
      targets,
      editor,
    })
  }

  const addManufacturing = (finding: ManufacturingFinding) => {
    const targets = finding.targets.filter((target) => partIds.has(target.id))
    if (targets.length === 0) return
    addFinding(
      'M',
      finding.code,
      severityFor(finding.code),
      finding.message,
      targets.map((target) => ({
        id: target.id,
        label: target.label,
        selection: { kind: 'part' as const, id: target.id },
        cabinetId: target.cabinetId,
        parentId: target.parentId,
      })),
      editorForCode(finding.code),
    )
  }
  snapshot.manufacturing.findings.forEach(addManufacturing)

  snapshot.production.findings.forEach((finding) => {
    const targets = finding.targets.filter((target) =>
      target.selection.kind === 'part'
        ? partIds.has(target.selection.id)
        : cabinetIds.has(target.selection.id),
    )
    if (targets.length === 0) return
    addFinding(
      'F',
      finding.kind,
      finding.kind === 'unassessed' ? 'info' : 'review',
      finding.message,
      targets.map((target) => ({
        id: target.selection.id,
        label: target.label,
        selection: { kind: target.selection.kind, id: target.selection.id },
        cabinetId: null,
        parentId: null,
      })),
      editorForProduction(finding.kind),
    )
  })

  const effective: CabinetSetupValue[] = []
  const cabinets = input.scene.components.filter(
    (component): component is Extract<typeof component, { kind: 'carcase' }> =>
      component.kind === 'carcase' && cabinetIds.has(component.id),
  )
  for (const cabinet of cabinets) {
    const sources = catalogueSources(cabinet, input.scene.cabinetRules)
    for (const field of CORE_FIELDS) {
      const value = fieldValue(cabinet.params[field])
      if (value === undefined) continue
      const source = sources[field]
      effective.push({
        field: `${cabinet.label}.${field}`,
        value,
        source:
          source === 'company'
            ? 'company-rule'
            : source === 'catalogue'
              ? 'catalogue'
              : source === 'project'
                ? 'company-rule'
                : source === 'item'
                  ? 'item-override'
                  : cabinet.catalogue === undefined
                    ? 'detached-part'
                    : 'unresolved',
        ...(cabinet.catalogue === undefined
          ? {}
          : { reference: `${cabinet.catalogue.id}@${cabinet.catalogue.version}` }),
      })
    }
  }

  const hardware = carcaseHardware(input.scene).filter((entry) =>
    entry.componentId === null ? false : cabinetIds.has(entry.componentId),
  )
  const sheets = buildDrawingSheets(input.scene.parts, input.project.id)
  const labels = manufacturingLabels(records)

  return {
    itemId: item.id,
    itemName: item.name,
    cabinetIds: [...cabinetIds].sort(),
    effective,
    findings,
    impact: {
      cutlistRows: records
        .filter((record) => record.kind === 'board')
        .map((record) => record.id)
        .sort(),
      labels: [...labels.keys()].sort(),
      bomLines: hardware.map((entry) => `${entry.componentId ?? 'unassigned'}:${entry.key}`).sort(),
      operations: records
        .flatMap((record) =>
          record.operations.map((operation) => `${record.id}:${operation.label}`),
        )
        .sort(),
      drawings: sheets
        .filter((sheet) => sheet.kind === 'part' && partIds.has(sheet.partId))
        .map((sheet) => (sheet.kind === 'part' ? sheet.partId : ''))
        .filter((id) => id !== '')
        .sort(),
    },
  }
}
