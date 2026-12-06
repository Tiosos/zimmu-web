# Platform decision benchmark — 2026-12-04

**Decision gate:** `docs/superpowers/plans/2026-09-29-design-to-manufacturing-architecture.md` → _Platform decision gate_
**Method:** `scripts/benchmark-platform.mjs` (`pnpm benchmark:platform`), Vite dev on port 5178, headless Chromium with `--enable-precise-memory-info`
**Raw output:** `test-results/platform-benchmark.json` (gitignored; regenerate with the command below)
**2026-12-04 follow-up:** `2026-12-04-viewport-profile-notes.md` refines the interaction numbers below. The first pass dragged the scene while geometry was still building; with geometry settled both fixtures render at 60 fps, and the real bottleneck was per-part geometry construction. Sharing geometry by `shapeKey` cut stress-case geometry-ready time from 127 s to 30 s. The browser decision is unchanged.

## Fixtures

- **kitchenette-19** — 19 carcase modules built from `docs/superpowers/fixtures/2026-09-29-kitchenette-reference.json` (module count, categories and drawn widths). 170 generated parts, 16 KB `.zimmu`. This is a _representative_ fixture, not a site-verified or approved-release reproduction.
- **stress-57** — the same generator applied three times (57 modules, 513 parts, 47 KB `.zimmu`). A synthetic stress case, not a real kitchen.

Both fixtures were validated through `parseFile` before timing and were opened in the UI.

## Pure hot paths (in-page medians of 3 runs)

| Metric                              |      kitchenette-19 |           stress-57 |
| ----------------------------------- | ------------------: | ------------------: |
| Modules / parts                     |            19 / 170 |            57 / 513 |
| `parseFile`                         |              0.1 ms |              0.6 ms |
| Serialise-equivalent                |              0.1 ms |              0.4 ms |
| `applyPipeline` regeneration        |             29.8 ms |             91.9 ms |
| `buildDrawingSheets`                | 0.9 ms (171 sheets) | 2.3 ms (514 sheets) |
| `buildProductionPacket` (mean of 3) |     939 ms (753 KB) |   1303 ms (1.77 MB) |

Parsing and serialisation are effectively free. Regeneration scales roughly linearly with module count and stays below 100 ms even at 57 modules. Drawing-sheet construction is also small. The only expensive pure operation is production-packet generation (PDF + ZIP + SHA-256), which is a deliberate export action, not an interactive path.

## Browser UI (one page load per fixture)

| Metric                           |                kitchenette-19 |                       stress-57 |
| -------------------------------- | ----------------------------: | ------------------------------: |
| Open → first board node          |                      1,505 ms |                       11,567 ms |
| Save → dirty indicator clears    |                        168 ms |                        2,803 ms |
| JS heap growth after open        |                       46.8 MB |                         89.4 MB |
| rAF during a 24-step canvas drag | 42.7 fps (33 frames / 750 ms) | 14.1 fps (37 frames / 2,550 ms) |

`openMs` and `saveMs` are UI wall clock including Playwright polling, not in-app instrumentation. Heap growth uses Chrome's `performance.memory` (JS heap, not WASM module RSS). The drag is synthetic pointer input in headless Chrome; it measures the render loop under load, not a user-perceived frame-time trace.

## Interpretation

- At the representative kitchenette size the browser is responsive: ~1.5 s open, ~0.17 s save, ~43 fps while orbiting.
- Scaling from 19 to 57 modules (3×) grows open time 7.7×, save time 16.7× and heap 1.9×, while interaction drops from ~43 fps to ~14 fps. The pure parse/regenerate paths grow only ~3×, so the stress-case cost is **not** in file parsing or the pipeline; it is in the rendering/geometry-delivery path. This is a hypothesis from these measurements, not a profiler trace — the next investigation should profile draw calls and geometry uploads in `viewport.tsx`.
- A ~1 s production-packet build is acceptable for an explicit export. It is not worth a native rewrite on its own.

## Decision

**Keep the browser product.** The measured evidence does not justify a Tauri wrapper or native migration now: the common fixture size is usable, and the stress-case bottleneck is localised to rendering rather than the platform. Before revisiting the platform gate, do one targeted browser-side optimisation pass on the viewport/geometry path and re-run this benchmark. Only if that fails to bring the stress case near interactive frame rates should the platform question be reopened with a native prototype.

No claim is made about site-verified dimensions, machine readiness, or the accuracy of the reference fixture beyond the facts recorded in `2026-09-29-kitchenette-reference.json`.

## Reproduce

```bash
# Uses the pinned Playwright browser if installed; otherwise point at a local Chrome.
PW_CHROMIUM_EXECUTABLE="C:/Program Files/Google/Chrome/Application/chrome.exe" pnpm benchmark:platform
```

The script starts its own Vite dev server on port 5178 (`BENCHMARK_PORT` overrides it), writes `test-results/platform-benchmark.json`, and shuts the server down on exit.
