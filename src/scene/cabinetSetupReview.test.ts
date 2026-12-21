import { describe, expect, it } from 'vitest'
import { CABINET_CATALOGUE } from './catalogue'
import { reviewCabinetSetup, setupTargetExists } from './cabinetSetupReview'
import { manufacturingProject } from './__fixtures__/manufacturingProject'
import { defaultProject } from './projectStructure'
import type { CarcaseComponent } from './types'

const cabinet = (): CarcaseComponent => ({
  kind: 'carcase',
  id: 'cmp_review',
  label: 'Base 600',
  parentId: null,
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  rotationOrder: 'XYZ',
  visible: true,
  params: { ...CABINET_CATALOGUE[0].params },
  catalogue: {
    id: CABINET_CATALOGUE[0].catalogueId,
    version: CABINET_CATALOGUE[0].catalogueVersion,
    overrides: {},
  },
})

describe('reviewCabinetSetup', () => {
  it('returns null for an unknown item', () => {
    const scene = manufacturingProject()
    expect(
      reviewCabinetSetup({ scene, project: defaultProject(scene, 'review'), itemId: 'missing' }),
    ).toBeNull()
  })

  it('reports effective values with catalogue and item-override provenance', () => {
    const component = cabinet()
    component.params.width = 777
    component.catalogue!.overrides = { width: 777 }
    const scene = manufacturingProject()
    scene.components = [component]
    const project = defaultProject(scene, 'review')
    const review = reviewCabinetSetup({
      scene,
      project,
      itemId: project.areas[0].rooms[0].items[0].id,
    })
    expect(review).not.toBeNull()
    const width = review!.effective.find((entry) => entry.field.endsWith('.width'))
    expect(width?.value).toBe('777')
    expect(width?.source).toBe('item-override')
    expect(review!.effective.some((entry) => entry.source === 'catalogue')).toBe(true)
  })

  it('keeps finding ids stable across identical reruns and changes them with the target', () => {
    const scene = manufacturingProject()
    scene.parts[0].material = 'missing-material'
    const project = defaultProject(scene, 'review')
    const itemId = project.areas[0].rooms[0].items[0].id
    const first = reviewCabinetSetup({ scene, project, itemId })
    const second = reviewCabinetSetup({ scene, project, itemId })
    expect(first!.findings.map((finding) => finding.id)).toEqual(
      second!.findings.map((finding) => finding.id),
    )
    expect(first!.findings.some((finding) => finding.code === 'stock-unresolved')).toBe(true)
    expect(
      first!.findings
        .find((finding) => finding.code === 'stock-unresolved')!
        .targets.every((target) => target.selection.kind === 'part'),
    ).toBe(true)
    const withoutPart = {
      ...project,
      areas: project.areas.map((area) => ({
        ...area,
        rooms: area.rooms.map((room) => ({
          ...room,
          items: room.items.map((item) => ({ ...item, rootPartIds: [] })),
        })),
      })),
    }
    const scoped = reviewCabinetSetup({ scene, project: withoutPart, itemId })
    expect(scoped!.findings.some((finding) => finding.code === 'stock-unresolved')).toBe(false)
  })

  it('summarises cutlist, labels, operations and drawings from the item records', () => {
    const scene = manufacturingProject()
    const project = defaultProject(scene, 'review')
    const review = reviewCabinetSetup({
      scene,
      project,
      itemId: project.areas[0].rooms[0].items[0].id,
    })
    expect(review!.impact.cutlistRows.length).toBeGreaterThan(0)
    expect(review!.impact.labels.length).toBeGreaterThan(0)
  })

  it('checks part and component targets against the current scene', () => {
    const scene = manufacturingProject()
    expect(setupTargetExists(scene, { kind: 'part', id: scene.parts[0].id })).toBe(true)
    expect(setupTargetExists(scene, { kind: 'component', id: scene.components[0].id })).toBe(true)
    expect(setupTargetExists(scene, { kind: 'part', id: 'missing' })).toBe(false)
  })

  it('marks a cabinet without a catalogue pin as detached', () => {
    const scene = manufacturingProject()
    const component = cabinet()
    delete component.catalogue
    scene.components = [component]
    const project = defaultProject(scene, 'review')
    const review = reviewCabinetSetup({
      scene,
      project,
      itemId: project.areas[0].rooms[0].items[0].id,
    })
    expect(review!.effective.every((entry) => entry.source === 'detached-part')).toBe(true)
  })
})
