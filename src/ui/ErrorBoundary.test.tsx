import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { ErrorBoundary } from './ErrorBoundary'
import { isChunkLoadError } from '../lib/chunkLoadError'

interface Flags {
  explode: boolean
}

function Bomb({ flags }: { flags: Flags }): ReactElement {
  if (flags.explode) throw new Error('boom')
  return <div>healthy</div>
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('adds no DOM when healthy', () => {
    const { container } = render(
      <ErrorBoundary fallback={() => <div>fallback</div>}>
        <div data-testid="child">ok</div>
      </ErrorBoundary>,
    )
    expect(container.innerHTML).toBe('<div data-testid="child">ok</div>')
  })

  it('shows the fallback on a render throw, and reset restores children', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const user = userEvent.setup()
    const flags: Flags = { explode: true }
    render(
      <ErrorBoundary
        fallback={(err, reset) => (
          <div role="alert">
            {err.message}
            <button
              onClick={() => {
                flags.explode = false
                reset()
              }}
            >
              reset
            </button>
          </div>
        )}
      >
        <Bomb flags={flags} />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('alert').textContent).toContain('boom')

    await user.click(screen.getByRole('button', { name: 'reset' }))
    expect(screen.getByText('healthy')).not.toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('clears only when a resetKeys entry actually changes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const flags: Flags = { explode: true }
    const fallback = () => <div role="alert">boom</div>
    const { rerender } = render(
      <ErrorBoundary resetKeys={['a']} fallback={fallback}>
        <Bomb flags={flags} />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('alert').textContent).toContain('boom')

    flags.explode = false
    rerender(
      <ErrorBoundary resetKeys={['a']} fallback={fallback}>
        <Bomb flags={flags} />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('alert').textContent).toContain('boom')

    rerender(
      <ErrorBoundary resetKeys={['b']} fallback={fallback}>
        <Bomb flags={flags} />
      </ErrorBoundary>,
    )
    expect(screen.getByText('healthy')).not.toBeNull()
  })

  it('reports errors through onError', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const spy = vi.fn()
    render(
      <ErrorBoundary onError={spy} fallback={() => <div role="alert">boom</div>}>
        <Bomb flags={{ explode: true }} />
      </ErrorBoundary>,
    )
    expect(spy).toHaveBeenCalledWith(expect.any(Error), expect.any(Object))
  })
})

describe('isChunkLoadError', () => {
  it.each([
    'Failed to fetch dynamically imported module: /src/ui/BomModal.tsx',
    'error loading dynamically imported module',
    'Importing a module script failed',
  ])('recognises %j', (message) => {
    expect(isChunkLoadError(new Error(message))).toBe(true)
  })

  it('recognises a ChunkLoadError by name', () => {
    const error = new Error('something else')
    error.name = 'ChunkLoadError'
    expect(isChunkLoadError(error)).toBe(true)
  })

  it('does not classify an ordinary render error or a non-error', () => {
    expect(isChunkLoadError(new Error('boom'))).toBe(false)
    expect(isChunkLoadError('ChunkLoadError')).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
  })
})
