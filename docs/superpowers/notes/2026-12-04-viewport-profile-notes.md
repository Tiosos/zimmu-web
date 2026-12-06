# Viewport/geometry profile — 2026-12-04

**Follow-up to:** `2026-12-04-platform-benchmark-notes.md`
**Hook:** DEV-only `window.__zimmuViewportProfile` in `src/render/viewport.tsx`
**Run:** `PW_CHROMIUM_EXECUTABLE=... pnpm benchmark:platform`, two fixtures opened in headless Chromium

## What changed in the measurement

The first benchmark measured interaction immediately after the first tree node appeared. That was still during geometry construction, so its 14 fps stress-case number was measuring the build, not the render loop. The benchmark now waits for the tree's pending spinners (`⟳`) to clear and reports `geometryReadyMs` separately.

## Results

| Field                                 |                        kitchenette-19 |      stress-57 |
| ------------------------------------- | ------------------------------------: | -------------: |
| First board node                      |                              1,572 ms |      13,313 ms |
| All geometry ready                    |                             39,345 ms |     127,183 ms |
| Heap growth after open                |                              101.8 MB |       297.5 MB |
| Drag interaction after geometry ready |                              60.0 fps |       60.0 fps |
| Draw calls (last frame)               |                                    22 |             22 |
| Triangles (last frame)                |                                21,004 |         21,004 |
| Frame interval median / p95           |                        16.7 / 16.9 ms | 16.6 / 16.9 ms |
| Render CPU median / p95               |                          0.6 / 1.0 ms |   0.9 / 4.7 ms |
| CDP script time during drag           |                                 24 ms |          44 ms |
| Raycast samples                       | 0 (normal orbit, no face interaction) |              0 |

`renderer.info.render.calls` is a per-frame counter sampled after the drag; 22 calls for hundreds of meshes means Three.js is already batching what it draws. The render loop is not the stress-case bottleneck.

## Conclusion

The dominant cost is **building geometry for every part**, not drawing it or parsing the file:

- 170 parts take ~39 s to build; 513 parts take ~127 s.
- Once geometry is ready, both fixtures render at a stable 60 fps with sub-millisecond median CPU per frame and only 22 draw calls.
- Heap growth scales with part count, consistent with retaining one `BufferGeometry` per part.

So the single targeted optimisation is to **build each distinct part shape once and share its `BufferGeometry` across parts with the same `shapeKey`**, instead of issuing one worker `buildPart` RPC per part. `shapeKey` already excludes id, position, material and colour — exactly the data that should not force a new solid — and includes dimensions and every cut. Cached geometries need reference counting so deleting or changing one part does not dispose a shape still used by another.

Not chosen: viewport draw-call batching (already 22 calls), raycast throttling (not active during orbit), or a platform rewrite (render loop is already 60 fps).

## Acceptance for the optimisation

- `buildPart` call count for the benchmark fixtures drops toward the number of unique shape keys, not the number of parts.
- `geometryReadyMs` falls materially for both fixtures.
- Post-build interaction stays at 60 fps with no increase in draw calls or frame CPU.
- Existing geometry lifecycle tests (delete before build, error removal, `replaceScene` invalidation) still pass, plus a new dedupe/lifecycle test.

## Implemented optimisation and result

`useScene` now caches one `BufferGeometry` per `shapeKey`, shares it across all parts with that key, refcounts the users so removing or changing one part cannot dispose another's geometry, and deduplicates in-flight worker builds by shape key. A unit test pins that two identical boards cause only one build (besides the kernel warm-up), that deleting one owner keeps the other's geometry, and that changing one part rebuilds only that part.

| Fixture        | Geometry ready before | Geometry ready after | Interaction after | Draw calls |
| -------------- | --------------------: | -------------------: | ----------------: | ---------: |
| kitchenette-19 |             39,345 ms |     20,027 ms (−49%) |          60.0 fps |         22 |
| stress-57      |            127,183 ms |     30,167 ms (−76%) |          60.0 fps |         22 |

First-node times (1.5 s / 11.3 s) and save times are unchanged; that is expected — the change is in background geometry construction. Heap growth readings moved in different directions between runs (GC timing is not controlled here), so they are not used as an acceptance criterion. The platform decision remains **browser**: the measured bottleneck was build time, not rendering, and it is now roughly a quarter of the original stress-case cost.
