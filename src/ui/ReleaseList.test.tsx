import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ReleaseList } from './ReleaseList'
import { makeRelease, reviewAssessment } from '../scene/__fixtures__/release'

afterEach(cleanup)

it('renders nothing when no release is recorded', () => {
  const { container } = render(<ReleaseList releases={[]} integrity={[]} />)
  expect(container.textContent).toBe('')
})

it('lists newest first, labels the name self-declared and marks older releases superseded', async () => {
  const one = await makeRelease({ id: 'r1', revision: 1 })
  const two = await makeRelease({ id: 'r2', revision: 2, packetSha256: 'b'.repeat(64) })
  render(<ReleaseList releases={[one, two]} integrity={['ok', 'ok']} />)
  const rows = within(screen.getByRole('region', { name: 'Recorded releases' })).getAllByRole(
    'listitem',
  )
  expect(rows[0].textContent).toContain('Revision 2')
  expect(rows[0].textContent).toContain('Latest recorded')
  expect(rows[1].textContent).toContain('Revision 1')
  expect(rows[1].textContent).toContain('Older recorded')
  expect(rows[0].textContent).toContain('Sam Designer (self-declared, unverified)')
  expect(rows[0].textContent).toContain('bbbbbbbbbbbb')
  expect(screen.getByText(/accidental corruption only/)).toBeTruthy()
})

it('shows each integrity state, including still checking', async () => {
  const one = await makeRelease({ id: 'r1', revision: 1 })
  const two = await makeRelease({ id: 'r2', revision: 2, packetSha256: 'b'.repeat(64) })
  const { rerender } = render(
    <ReleaseList releases={[one, { unreadable: true, raw: {} }, two]} integrity={null} />,
  )
  // An unreadable row is known to be unreadable without waiting for any hash.
  expect(screen.getAllByText('Checking integrity…')).toHaveLength(2)
  expect(screen.getByText(/Unreadable entry, preserved/)).toBeTruthy()
  rerender(
    <ReleaseList
      releases={[one, { unreadable: true, raw: {} }, two]}
      integrity={['ok', 'unreadable', 'corrupted']}
    />,
  )
  expect(screen.getByText('Integrity check passed')).toBeTruthy()
  expect(screen.getByText(/Integrity check failed/)).toBeTruthy()
  expect(screen.getByText(/Unreadable entry, preserved/)).toBeTruthy()
})

it('says how many open review items were acknowledged, and nothing for a ready release', async () => {
  const ready = await makeRelease({ id: 'r1', revision: 1, acknowledgedReviewItems: 0 })
  const reviewed = await makeRelease({
    id: 'r2',
    revision: 2,
    packetSha256: 'b'.repeat(64),
    assessment: reviewAssessment('b'.repeat(64), 9),
    acknowledgedReviewItems: 9,
  })
  render(<ReleaseList releases={[ready, reviewed]} integrity={['ok', 'ok']} />)
  const rows = within(screen.getByRole('region', { name: 'Recorded releases' })).getAllByRole(
    'listitem',
  )
  expect(rows[0].textContent).toContain('Recorded with 9 open review items acknowledged')
  expect(rows[1].textContent).not.toContain('acknowledged')
})

it('offers comparison only for verified releases and passes the chosen snapshot', async () => {
  const release = await makeRelease()
  const onCompare = vi.fn()
  const { rerender } = render(
    <ReleaseList releases={[release]} integrity={null} onCompare={onCompare} />,
  )
  expect(screen.queryByRole('button', { name: /Compare current design/ })).toBeNull()
  rerender(<ReleaseList releases={[release]} integrity={['corrupted']} onCompare={onCompare} />)
  expect(screen.queryByRole('button', { name: /Compare current design/ })).toBeNull()
  rerender(<ReleaseList releases={[release]} integrity={['ok']} onCompare={onCompare} />)
  fireEvent.click(screen.getByRole('button', { name: 'Compare current design with revision 1' }))
  expect(onCompare).toHaveBeenCalledWith(release)
})

it('shows workflow status and imports a receipt for that release', async () => {
  const release = await makeRelease()
  const receipt = {
    schemaVersion: 1,
    kind: 'workflow-handoff-receipt',
    contractId: `project_test:${release.packetSha256}`,
    packetSha256: release.packetSha256,
    status: 'acknowledged',
    registeredAt: '2026-12-07T01:00:00.000Z',
    acknowledgedAt: '2026-12-07T02:00:00.000Z',
  }
  const onApplyReceipt = vi.fn().mockResolvedValue({ ok: true })
  render(
    <ReleaseList
      releases={[release]}
      integrity={['ok']}
      workflowStatuses={['registered']}
      projectId="project_test"
      onApplyReceipt={onApplyReceipt}
    />,
  )
  expect(screen.getByText(/Registered by workflow/)).toBeTruthy()
  const input = screen.getByLabelText('Import workflow receipt for revision 1')
  fireEvent.change(input, {
    target: {
      files: [new File([JSON.stringify(receipt)], 'receipt.json', { type: 'application/json' })],
    },
  })
  await waitFor(() =>
    expect(onApplyReceipt).toHaveBeenCalledWith({ releaseId: release.id, receipt }),
  )
  expect(await screen.findByText('Receipt imported.')).toBeTruthy()
})

it('shows withdrawn status and imports a workflow withdrawal', async () => {
  const release = await makeRelease()
  const withdrawal = {
    schemaVersion: 1,
    kind: 'workflow-handoff-withdrawal',
    contractId: `project_test:${release.packetSha256}`,
    packetSha256: release.packetSha256,
    withdrawnAt: '2026-12-07T03:00:00.000Z',
    reason: 'Incorrect panel quantity',
  }
  const onApplyWithdrawal = vi.fn().mockResolvedValue({ ok: true })
  render(
    <ReleaseList
      releases={[release]}
      integrity={['ok']}
      workflowStatuses={['withdrawn']}
      projectId="project_test"
      onApplyWithdrawal={onApplyWithdrawal}
    />,
  )
  expect(screen.getByText(/Withdrawn by workflow/)).toBeTruthy()
  const input = screen.getByLabelText('Import workflow withdrawal for revision 1')
  fireEvent.change(input, {
    target: {
      files: [
        new File([JSON.stringify(withdrawal)], 'withdrawal.json', { type: 'application/json' }),
      ],
    },
  })
  await waitFor(() =>
    expect(onApplyWithdrawal).toHaveBeenCalledWith({ releaseId: release.id, withdrawal }),
  )
  expect(await screen.findByText('Withdrawal imported.')).toBeTruthy()
})

it('opens a frozen snapshot as a copy', async () => {
  const release = await makeRelease({
    handoff: {
      contractId: `project_test:${'a'.repeat(64)}`,
      exportedAt: '2026-12-09T00:00:00.000Z',
      receipts: [],
      projectSnapshot: { schemaVersion: 1, json: '{}', sha256: '0'.repeat(64) },
    },
  })
  const onOpenReleaseCopy = vi.fn().mockResolvedValue({ ok: true })
  render(
    <ReleaseList
      releases={[release]}
      integrity={['ok']}
      projectId="project_test"
      onOpenReleaseCopy={onOpenReleaseCopy}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Open snapshot of revision 1 as copy' }))
  await waitFor(() => expect(onOpenReleaseCopy).toHaveBeenCalledWith(release, undefined))
  expect(await screen.findByText(/Opened a copy of revision 1/)).toBeTruthy()
})
