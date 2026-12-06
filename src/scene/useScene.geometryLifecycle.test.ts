import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardPart, Scene } from './types'

const mockBuildPart = vi.fn()

vi.mock('comlink', () => ({
  wrap: () => ({ buildPart: mockBuildPart, exportStep: vi.fn() }),
  expose: vi.fn(),
  transfer: vi.fn((data: unknown) => data),
}))

vi.stubGlobal(
  'Worker',
  vi.fn(function MockWorker() {}),
)

const { useScene } = await import('./useScene')

const GEOMETRY = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
}

const EMPTY_SCENE: Scene = {
  parts: [],
  materials: {},
  hardware: [],
  joints: [],
  components: [],
}

const BOARD: BoardPart = {
  kind: 'board',
  id: 'board_lifecycle',
  label: 'Board 1',
  length: 200,
  width: 100,
  thickness: 25,
  grain: 'free',
  material: '',
  color: '#888888',
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  rotationOrder: 'XYZ',
  cuts: [],
  visible: true,
  parentId: null,
  driven: false,
}
const WITH_BOARD: Scene = { ...EMPTY_SCENE, parts: [BOARD] }

// The kernel warm-up on an empty scene is the first buildPart call; the part under test is the
// next one, so the scripted behaviour is attached to the board's own spec instead of call order.
const isBoardSpec = (spec: { length: number }) => spec.length === BOARD.length

describe('useScene geometry lifecycle', () => {
  beforeEach(() => {
    mockBuildPart.mockReset()
  })

  it('removes pending state when a part is deleted before its first build completes', async () => {
    let release: (value: typeof GEOMETRY) => void = () => {}
    mockBuildPart.mockImplementation((spec: { length: number }) =>
      isBoardSpec(spec)
        ? new Promise<typeof GEOMETRY>((resolve) => (release = resolve))
        : Promise.resolve(GEOMETRY),
    )

    const { result } = renderHook(() => useScene())
    act(() => result.current.replaceScene(WITH_BOARD))
    const id = BOARD.id

    await waitFor(() => expect(result.current.pendingIds.has(id)).toBe(true))

    act(() => result.current.onRemove(id))

    expect(result.current.scene.parts.some((p) => p.id === id)).toBe(false)
    expect(result.current.pendingIds.has(id)).toBe(false)
    expect(result.current.errors.has(id)).toBe(false)
    expect(result.current.geometries.has(id)).toBe(false)

    await act(async () => release(GEOMETRY))

    // The worker completion captured the old sequence. Deletion removes that sequence, so the
    // completion is stale and cannot resurrect any geometry or bookkeeping for the dead part.
    expect(result.current.pendingIds.has(id)).toBe(false)
    expect(result.current.errors.has(id)).toBe(false)
    expect(result.current.geometries.has(id)).toBe(false)
  })

  it('removes a build error when the failed part is deleted', async () => {
    mockBuildPart.mockImplementation((spec: { length: number }) =>
      isBoardSpec(spec) ? Promise.reject(new Error('bad solid')) : Promise.resolve(GEOMETRY),
    )

    const { result } = renderHook(() => useScene())
    act(() => result.current.replaceScene(WITH_BOARD))
    const id = BOARD.id

    await waitFor(() => expect(result.current.errors.get(id)).toBe('bad solid'))
    act(() => result.current.onRemove(id))

    expect(result.current.errors.has(id)).toBe(false)
    expect(result.current.pendingIds.has(id)).toBe(false)
  })

  it('builds a shared shape once and keeps it when one owner is removed', async () => {
    mockBuildPart.mockResolvedValue(GEOMETRY)
    const twin = { ...BOARD, id: 'board_twin', label: 'Board 2', position: { x: 300, y: 0, z: 0 } }
    const { result } = renderHook(() => useScene())
    act(() => result.current.replaceScene({ ...WITH_BOARD, parts: [BOARD, twin] }))
    await waitFor(() => expect(result.current.geometries.size).toBe(2))

    // One kernel warm-up call plus one build for the identical 200 x 100 x 25 shape.
    expect(mockBuildPart).toHaveBeenCalledTimes(2)
    const shared = result.current.geometries.get(BOARD.id)
    expect(result.current.geometries.get(twin.id)).toBe(shared)

    const callsBeforeRemoval = mockBuildPart.mock.calls.length
    act(() => result.current.onRemove(BOARD.id))
    expect(result.current.geometries.has(BOARD.id)).toBe(false)
    expect(result.current.geometries.get(twin.id)).toBe(shared)
    expect(mockBuildPart).toHaveBeenCalledTimes(callsBeforeRemoval)
  })

  it('rebuilds only the part whose shape changed', async () => {
    mockBuildPart.mockResolvedValue(GEOMETRY)
    const twin = { ...BOARD, id: 'board_twin', label: 'Board 2', position: { x: 300, y: 0, z: 0 } }
    const { result } = renderHook(() => useScene())
    act(() => result.current.replaceScene({ ...WITH_BOARD, parts: [BOARD, twin] }))
    await waitFor(() => expect(result.current.geometries.size).toBe(2))

    const shared = result.current.geometries.get(BOARD.id)
    const callsBeforeEdit = mockBuildPart.mock.calls.length
    act(() => result.current.onUpdate(BOARD.id, (part) => ({ ...part, length: 300 })))
    await waitFor(() => expect(result.current.geometries.get(BOARD.id)).not.toBe(shared))

    expect(result.current.geometries.get(twin.id)).toBe(shared)
    expect(mockBuildPart).toHaveBeenCalledTimes(callsBeforeEdit + 1)
  })

  it('replaceScene clears geometry errors and invalidates in-flight builds', async () => {
    let release: (value: typeof GEOMETRY) => void = () => {}
    mockBuildPart.mockImplementation((spec: { length: number }) =>
      isBoardSpec(spec)
        ? new Promise<typeof GEOMETRY>((resolve) => (release = resolve))
        : Promise.resolve(GEOMETRY),
    )

    const { result } = renderHook(() => useScene())
    act(() => result.current.replaceScene(WITH_BOARD))
    const id = BOARD.id
    await waitFor(() => expect(result.current.pendingIds.has(id)).toBe(true))

    act(() => result.current.replaceScene(EMPTY_SCENE))
    expect(result.current.pendingIds.size).toBe(0)
    expect(result.current.errors.size).toBe(0)
    expect(result.current.geometries.size).toBe(0)

    await act(async () => release(GEOMETRY))
    expect(result.current.geometries.has(id)).toBe(false)
    expect(result.current.pendingIds.has(id)).toBe(false)
  })
})
