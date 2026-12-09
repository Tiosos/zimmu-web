import { useState, useEffect, useCallback } from 'react'
import type { MaterialDef } from './types'
import { withoutUse } from './effectiveMaterials'
import {
  readLibrary,
  writeLibraryEntry,
  deleteLibraryEntry,
  readClearance,
  writeClearance,
  DEFAULT_CLEARANCE,
} from './idb'

export interface UseMaterialLibraryResult {
  library: Record<string, MaterialDef>
  replaceLibrary: (library: Record<string, MaterialDef>) => void
  clearance: number
  saveRate: (name: string, def: MaterialDef) => void
  deleteEntry: (name: string) => void
  setClearance: (mm: number) => void
}

export function useMaterialLibrary(): UseMaterialLibraryResult {
  const [library, setLibrary] = useState<Record<string, MaterialDef>>({})
  const [clearance, setClearanceState] = useState(DEFAULT_CLEARANCE)

  useEffect(() => {
    readLibrary()
      .then(setLibrary)
      .catch((err: unknown) => console.error('Failed to load material library:', err))
    readClearance()
      .then(setClearanceState)
      .catch((err: unknown) => console.error('Failed to load tool clearance:', err))
  }, [])

  const saveRate = useCallback((name: string, fullDef: MaterialDef) => {
    // `use` is a per-project fact: a library entry carrying it would make a same-named material in
    // another project edge stock.
    const def = withoutUse(fullDef)
    setLibrary((prev) => ({ ...prev, [name]: def }))
    void writeLibraryEntry(name, def).catch((err: unknown) =>
      console.error('Failed to save material library entry:', err),
    )
  }, [])

  const deleteEntry = useCallback((name: string) => {
    setLibrary((prev) => {
      const next = { ...prev }
      delete next[name]
      return next
    })
    void deleteLibraryEntry(name).catch((err: unknown) =>
      console.error('Failed to delete material library entry:', err),
    )
  }, [])

  const setClearance = useCallback((mm: number) => {
    setClearanceState(mm)
    void writeClearance(mm).catch((err: unknown) =>
      console.error('Failed to save tool clearance:', err),
    )
  }, [])

  const replaceLibrary = useCallback(
    (nextLibrary: Record<string, MaterialDef>) => {
      const next = { ...nextLibrary }
      setLibrary(next)
      const writes = Object.entries(next).map(([name, def]) => writeLibraryEntry(name, def))
      const removals = Object.keys(library)
        .filter((name) => !(name in next))
        .map((name) => deleteLibraryEntry(name))
      void Promise.all([...writes, ...removals]).catch((err: unknown) =>
        console.error('Failed to restore material library:', err),
      )
    },
    [library],
  )

  return { library, replaceLibrary, clearance, saveRate, deleteEntry, setClearance }
}
