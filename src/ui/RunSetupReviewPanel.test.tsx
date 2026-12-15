import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RunSetupReviewPanel, type RunOption } from './RunSetupReviewPanel'
import type { RunSetupReview } from '../scene/runSetupReview'

const review: RunSetupReview = {
  runId: 'cmp_a|cmp_b',
  memberIds: ['cmp_a', 'cmp_b'],
  itemIds: ['item_a', 'item_b'],
  itemNames: ['Base A', 'Base B'],
  findings: [
    {
      id: 'M-stock-1',
      severity: 'blocker',
      code: 'stock-unresolved',
      message: 'Material is not resolved.',
      targets: [
        {
          id: 'part_1',
          label: 'Side',
          selection: { kind: 'part', id: 'part_1' },
          cabinetId: 'cmp_a',
          parentId: null,
        },
      ],
      editor: 'materials',
      affectedItemIds: ['item_a', 'item_b'],
      occurrences: 2,
    },
  ],
  impact: {
    cutlistRows: ['part_1'],
    labels: ['part_1'],
    bomLines: ['cmp_a:hinge'],
    operations: ['part_1:drill'],
    drawings: ['part_1'],
    itemCount: 2,
  },
  warnings: [],
}

const runs: RunOption[] = [{ id: review.runId, label: 'Run 1 · 2 cabinets', review }]

describe('RunSetupReviewPanel', () => {
  afterEach(cleanup)

  it('shows the empty state with no runs', () => {
    render(<RunSetupReviewPanel runs={[]} />)
    expect(screen.getByText('No cabinet runs are defined in this project.')).toBeTruthy()
  })

  it('shows run totals and occurrence counts', () => {
    render(<RunSetupReviewPanel runs={runs} />)
    expect(screen.getByText(/2 items · 1 blocker · 0 review · 0 info · read-only/)).toBeTruthy()
    expect(screen.getByText(/Base A, Base B · 2 occurrences/)).toBeTruthy()
    expect(screen.getByText('1 cutlist rows')).toBeTruthy()
  })

  it('opens the finding target in its editor', () => {
    const onOpenEditor = vi.fn()
    render(<RunSetupReviewPanel runs={runs} onOpenEditor={onOpenEditor} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open in Materials' }))
    expect(onOpenEditor).toHaveBeenCalledWith('materials', { kind: 'part', id: 'part_1' })
  })

  it('shows a status message', () => {
    render(<RunSetupReviewPanel runs={runs} status="The target is no longer in this revision." />)
    expect(screen.getByRole('status').textContent).toContain('no longer in this revision')
  })
})
