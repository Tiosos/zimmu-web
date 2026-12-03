import { useEffect, useRef } from 'react'
import { isChunkLoadError } from '../lib/chunkLoadError'

const cardClass =
  'flex max-w-xl flex-col gap-3 rounded-lg border border-border bg-background p-5 text-foreground shadow-xl'
const primaryClass =
  'rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90'
const secondaryClass =
  'rounded border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent'

function useFocusOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])
  return ref
}

/** Above App: no scene is reachable here, so the only action is a reload. */
export function RootFallback({ error }: { error: Error }) {
  const reloadRef = useFocusOnMount<HTMLButtonElement>()
  return (
    <main
      role="alert"
      aria-label="Application error"
      className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground"
    >
      <div className={cardClass}>
        <h1 className="text-lg font-semibold">Zimmu could not start</h1>
        <p className="text-sm text-muted-foreground">
          An error stopped the app before it could render. Reload to try again; unsaved work cannot
          be recovered from this screen.
        </p>
        <p className="break-words font-mono text-xs text-muted-foreground">{error.message}</p>
        <button
          ref={reloadRef}
          type="button"
          className={primaryClass}
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </div>
    </main>
  )
}

/** Inside App: the still-mounted hooks can serialize the current in-memory file. */
export function ShellFallback({ error, onDownload }: { error: Error; onDownload: () => void }) {
  const downloadRef = useFocusOnMount<HTMLButtonElement>()
  return (
    <section
      role="alert"
      aria-label="Workspace error"
      className="flex flex-1 items-center justify-center bg-background p-6 text-foreground"
    >
      <div className={cardClass}>
        <h2 className="text-lg font-semibold">The workspace could not be displayed</h2>
        <p className="text-sm text-muted-foreground">
          The download is a copy of the current in-memory file, including unsaved edits. Reloading
          reopens the last saved file instead.
        </p>
        <p className="break-words font-mono text-xs text-muted-foreground">{error.message}</p>
        <div className="flex flex-wrap gap-2">
          <button ref={downloadRef} type="button" className={primaryClass} onClick={onDownload}>
            Download recovery snapshot
          </button>
          <button type="button" className={secondaryClass} onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    </section>
  )
}

/** Used for the workspace and modal groups; closing the group leaves the rest of the app alive. */
export function PanelFallback({ error, onDismiss }: { error: Error; onDismiss: () => void }) {
  const chunkFailure = isChunkLoadError(error)
  const reloadRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    ;(chunkFailure ? reloadRef.current : closeRef.current)?.focus()
  }, [chunkFailure])

  return (
    <div
      role="alert"
      aria-label="Panel error"
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/85 p-6 text-foreground"
    >
      <div className={cardClass}>
        <h2 className="text-lg font-semibold">
          {chunkFailure ? 'A new version may be available' : 'This panel could not be opened'}
        </h2>
        <p className="text-sm text-muted-foreground">
          {chunkFailure
            ? 'A required file could not be loaded, usually because the app was updated while this tab was open. Reload to get the new version. Closing the panel may fail again until you reload.'
            : 'The panel hit an error. Closing it leaves the viewport, sidebar and file menu usable.'}
        </p>
        <p className="break-words font-mono text-xs text-muted-foreground">{error.message}</p>
        <div className="flex flex-wrap gap-2">
          <button
            ref={reloadRef}
            type="button"
            className={chunkFailure ? primaryClass : secondaryClass}
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
          <button
            ref={closeRef}
            type="button"
            className={chunkFailure ? secondaryClass : primaryClass}
            onClick={onDismiss}
          >
            Close panel
          </button>
        </div>
      </div>
    </div>
  )
}
