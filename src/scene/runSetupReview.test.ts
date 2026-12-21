import { describe, expect, it } from 'vitest'
import { reviewRunSetup } from './runSetupReview'
import { manufacturingProject } from './__fixtures__/manufacturingProject'
import { defaultProject } from './projectStructure'
import { runsOf } from './runs'

describe('reviewRunSetup', () => {
  it('returns null when no supplied member is a carcase', () => {
    const scene = manufacturingProject()
    expect(
      reviewRunSetup({ scene, project: defaultProject(scene, 'run'), memberIds: ['missing'] }),
    ).toBeNull()
  })

  it('aggregates the item mapped to a run from the existing run source', () => {
    const scene = manufacturingProject()
    const project = defaultProject(scene, 'run')
    const run = runsOf(scene.components, scene.materials)[0]
    expect(run).toBeDefined()
    const review = reviewRunSetup({ scene, project, memberIds: run.members })
    expect(review).not.toBeNull()
    expect(review!.memberIds).toEqual(run.members)
    expect(review!.impact.itemCount).toBeGreaterThan(0)
    expect(review!.impact.cutlistRows.length).toBeGreaterThan(0)
    expect(review!.warnings).toEqual([])
  })

  it('merges identical findings from items sharing a run member', () => {
    const scene = manufacturingProject()
    const project = defaultProject(scene, 'run')
    const base = project.areas[0].rooms[0].items[0]
    const second = { ...base, id: 'item_second', name: 'Second item' }
    project.areas[0].rooms[0].items.push(second)
    const review = reviewRunSetup({
      scene,
      project,
      memberIds: base.rootComponentIds,
    })
    expect(review).not.toBeNull()
    expect(review!.itemIds).toContain(base.id)
    expect(review!.itemIds).toContain(second.id)
    expect(review!.findings.every((finding) => finding.occurrences >= 1)).toBe(true)
    expect(review!.findings.every((finding) => finding.affectedItemIds.length >= 1)).toBe(true)
  })

  it('warns when a readable run has no joinery item mapping', () => {
    const scene = manufacturingProject()
    const project = defaultProject(scene, 'run')
    project.areas[0].rooms[0].items = project.areas[0].rooms[0].items.map((item) => ({
      ...item,
      rootComponentIds: [],
    }))
    const run = runsOf(scene.components, scene.materials)[0]
    const review = reviewRunSetup({ scene, project, memberIds: run.members })
    expect(review!.warnings).toContain(
      'This run has no matching joinery item in the project structure.',
    )
    expect(review!.findings).toEqual([])
  })
})
