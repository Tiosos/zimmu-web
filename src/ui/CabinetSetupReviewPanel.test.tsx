import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CabinetSetupReviewPanel } from './CabinetSetupReviewPanel'
import type { CabinetSetupReview } from '../scene/cabinetSetupReview'

const review: CabinetSetupReview = {
  itemId: 'item_1',
  itemName: 'Base cabinet',
  cabinetIds: ['cmp_1'],
  effective: [{ field: 'Base 600.width', value: '600', source: 'catalogue' }],
  findings: [
    {
      id: 'M-stock-unresolved-1',
      severity: 'blocker',
      code: 'stock-unresolved',
      message: 'Material is not resolved.',
      targets: [
        {
          id: 'part_1',
          label: 'Side',
          selection: { kind: 'part', id: 'part_1' },
          cabinetId: 'cmp_1',
          parentId: null,
        },
      ],
      editor: 'materials',
    },
  ],
  impact: {
    cutlistRows: ['part_1'],
    labels: ['part_1'],
    bomLines: ['cmp_1:hinge'],
    operations: ['part_1:drill'],
    drawings: ['part_1'],
  },
}

describe('CabinetSetupReviewPanel', () => {
  afterEach(cleanup)

  it('shows the empty state without an item', () => {
    render(<CabinetSetupReviewPanel review={null} />)
    expect(screen.getByText('Select a joinery item to review its effective setup.')).toBeTruthy()
  })

  it('shows effective setup, grouped findings and read-only impact counts', () => {
    render(<CabinetSetupReviewPanel review={review} />)
    expect(screen.getByText('Setup review — Base cabinet')).toBeTruthy()
    expect(screen.getByText('Base 600.width')).toBeTruthy()
    expect(screen.getByText(/Material is not resolved/)).toBeTruthy()
    expect(screen.getByText('1 cutlist rows')).toBeTruthy()
    expect(screen.getByText(/read-only; use a finding action/)).toBeTruthy()
  })

  it('opens the named editor with the finding target', () => {
    const onOpenEditor = vi.fn()
    render(<CabinetSetupReviewPanel review={review} onOpenEditor={onOpenEditor} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Open in Materials' })[0])
    expect(onOpenEditor).toHaveBeenCalledWith('materials', { kind: 'part', id: 'part_1' })
  })

  it('opens the first target and explains multi-target findings', () => {
    const onOpenEditor = vi.fn()
    const multi = {
      ...review,
      findings: [
        {
          ...review.findings[0],
          targets: [
            ...review.findings[0].targets,
            {
              id: 'part_2',
              label: 'Back',
              selection: { kind: 'part' as const, id: 'part_2' },
              cabinetId: 'cmp_1',
              parentId: null,
            },
          ],
        },
      ],
    }
    render(<CabinetSetupReviewPanel review={multi} onOpenEditor={onOpenEditor} />)
    expect(screen.getByText('2 targets · opens the first')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Open in Materials' })[0])
    expect(onOpenEditor).toHaveBeenCalledWith('materials', { kind: 'part', id: 'part_1' })
  })

  it('shows the stale-target status without editing', () => {
    render(
      <CabinetSetupReviewPanel
        review={review}
        status="The target is no longer in this revision; opened the editor without selection."
      />,
    )
    expect(screen.getByRole('status').textContent).toContain('no longer in this revision')
  })
})
