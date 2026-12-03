import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PanelFallback, RootFallback, ShellFallback } from './ErrorFallbacks'

const boom = new Error('boom')
let reload: ReturnType<typeof vi.spyOn>

function mockReload() {
  reload = vi.spyOn(window.location, 'reload').mockImplementation(() => undefined)
}

describe('error fallbacks', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('root alerts, focuses Reload and reloads the page', async () => {
    mockReload()
    const user = userEvent.setup()
    render(<RootFallback error={boom} />)
    expect(screen.getByRole('alert', { name: 'Application error' }).textContent).toContain('boom')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reload' }))
    await user.click(screen.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('shell offers a recovery download as well as Reload', async () => {
    mockReload()
    const user = userEvent.setup()
    const onDownload = vi.fn()
    render(<ShellFallback error={boom} onDownload={onDownload} />)
    expect(screen.getByRole('alert', { name: 'Workspace error' }).textContent).toContain(
      'Reloading reopens the last saved file',
    )
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Download recovery snapshot' }),
    )
    await user.click(screen.getByRole('button', { name: 'Download recovery snapshot' }))
    expect(onDownload).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('panel closes the group when the error is an ordinary render failure', async () => {
    mockReload()
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    render(<PanelFallback error={boom} onDismiss={onDismiss} />)
    expect(screen.getByRole('alert', { name: 'Panel error' }).textContent).toContain(
      'This panel could not be opened',
    )
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close panel' }))
    await user.click(screen.getByRole('button', { name: 'Close panel' }))
    expect(onDismiss).toHaveBeenCalledOnce()
    expect(reload).not.toHaveBeenCalled()
  })

  it('panel prioritises Reload and explains the chunk-load case', async () => {
    mockReload()
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    render(
      <PanelFallback
        error={new Error('Failed to fetch dynamically imported module: /src/ui/BomModal.tsx')}
        onDismiss={onDismiss}
      />,
    )
    const alert = screen.getByRole('alert', { name: 'Panel error' })
    expect(alert.textContent).toContain('A new version may be available')
    expect(alert.textContent).toContain('may fail again until you reload')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reload' }))
    await user.click(screen.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Close panel' }))
    expect(onDismiss).toHaveBeenCalledOnce()
  })
})
