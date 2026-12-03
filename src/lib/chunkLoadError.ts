const CHUNK_LOAD_MESSAGES = [
  'Failed to fetch dynamically imported module',
  'error loading dynamically imported module',
  'Importing a module script failed',
]

/** A rejected dynamic import is not a code bug: the only real recovery is a page reload. */
export function isChunkLoadError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as { name?: unknown; message?: unknown }
  if (candidate.name === 'ChunkLoadError') return true
  if (typeof candidate.message !== 'string') return false
  const message = candidate.message.toLowerCase()
  return CHUNK_LOAD_MESSAGES.some((fragment) => message.includes(fragment.toLowerCase()))
}
