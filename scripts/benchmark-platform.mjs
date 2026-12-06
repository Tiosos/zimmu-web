// Repeatable platform-decision benchmark. Starts a local Vite server, builds two loadable .zimmu
// fixtures from the anonymised kitchenette reference facts, measures the pure hot paths and the
// browser UI on the representative fixture, then writes test-results/platform-benchmark.json.
//
// PW_CHROMIUM_EXECUTABLE can point at a preinstalled Chromium/Chrome, as in playwright.config.ts.

import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.BENCHMARK_PORT ?? 5178)
const url = `http://localhost:${port}/`
const referenceUrl = '/docs/superpowers/fixtures/2026-09-29-kitchenette-reference.json'
const occtTimeout = 120_000

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const summary = (values) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return {
    samples: sorted.length,
    medianMs: sorted[Math.floor(sorted.length / 2)],
    p95Ms: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],
    maxMs: sorted[sorted.length - 1],
  }
}
const metric = (metrics, name) => metrics.find((entry) => entry.name === name)?.value ?? 0

async function waitForServer() {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // Vite has not bound the port yet.
    }
    await delay(250)
  }
  throw new Error(`Vite did not start at ${url}`)
}

async function buildFixturesAndPureMetrics(page) {
  return page.evaluate(
    async ({ referenceUrl: refUrl }) => {
      const [presets, project, file, pipeline, drawing, packet, componentTree] = await Promise.all([
        import('/src/scene/carcasePresets.ts'),
        import('/src/scene/projectStructure.ts'),
        import('/src/scene/useFile.ts'),
        import('/src/scene/pipeline.ts'),
        import('/src/geom/drawing.ts'),
        import('/src/ui/buildProductionPacket.ts'),
        import('/src/scene/componentTree.ts'),
      ])
      const reference = await (await fetch(refUrl)).json()
      const moduleCount = reference.cutlist.moduleCount
      const widths = reference.drawing.baseWidthsShownMm

      const envelope = (count) => {
        const scene = {
          parts: [],
          materials: { ...presets.PRESET_MATERIALS },
          hardware: [],
          joints: [],
          components: [],
        }
        for (let index = 0; index < count; index += 1) {
          const preset = presets.CARCASE_PRESETS[index % presets.CARCASE_PRESETS.length]
          scene.components.push({
            kind: 'carcase',
            id: `cmp_bench_${index}`,
            label: `Fixture module ${index + 1}`,
            parentId: null,
            position: { x: index * widths[index % widths.length], y: 0, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            rotationOrder: 'XYZ',
            visible: true,
            params: { ...preset.params, width: widths[index % widths.length] },
          })
        }
        return {
          version: file.FILE_FORMAT_VERSION,
          name: `Benchmark ${count} modules`,
          appVersion: 'benchmark',
          units: 'mm',
          createdAt: '2026-12-04T00:00:00.000Z',
          updatedAt: '2026-12-04T00:00:00.000Z',
          camera: { position: { x: 250, y: -200, z: 150 }, target: { x: 0, y: 0, z: 0 } },
          scene,
          project: project.defaultProject(scene, `benchmark-${count}`),
        }
      }

      const median = (values) => {
        const sorted = [...values].sort((a, b) => a - b)
        return sorted[Math.floor(sorted.length / 2)]
      }
      const timed = (fn, runs = 3) => {
        const samples = []
        let result
        for (let i = 0; i < runs; i += 1) {
          const start = performance.now()
          result = fn()
          samples.push(performance.now() - start)
        }
        return { medianMs: median(samples), samples, result }
      }
      const serialise = (value) =>
        JSON.stringify(
          value,
          (_key, item) => (typeof item === 'number' ? parseFloat(item.toFixed(6)) : item),
          2,
        )

      const fixtures = { representative: envelope(moduleCount), large: envelope(moduleCount * 3) }
      // Fail early if a generated fixture would be rejected by today's contract.
      for (const value of Object.values(fixtures)) file.parseFile(JSON.stringify(value))

      const pure = {}
      for (const [name, input] of Object.entries(fixtures)) {
        const text = JSON.stringify(input)
        const parsed = timed(() => file.parseFile(text))
        const serialised = timed(() => serialise(parsed.result))
        const regenerated = timed(() => pipeline.applyPipeline(parsed.result.scene))
        const scene = regenerated.result
        const byId = componentTree.componentsById(scene.components)
        const sheets = timed(() =>
          drawing.buildDrawingSheets(scene.parts, input.name, [], undefined, undefined, [], {
            materials: scene.materials,
            byId,
          }),
        )
        const packetInput = {
          scene,
          projectName: input.name,
          hardwareLibrary: {},
          materialLibrary: scene.materials,
        }
        let packetMs = 0
        let packetBytes = 0
        for (let i = 0; i < 3; i += 1) {
          const start = performance.now()
          const bytes = await packet.buildProductionPacket(packetInput)
          packetMs += performance.now() - start
          packetBytes = bytes.byteLength
        }
        pure[name] = {
          modules: scene.components.length,
          parts: scene.parts.length,
          fileBytes: text.length,
          parseMedianMs: parsed.medianMs,
          serialiseMedianMs: serialised.medianMs,
          regenerateMedianMs: regenerated.medianMs,
          drawingSheetsMedianMs: sheets.medianMs,
          drawingSheetCount: sheets.result.length,
          packetMeanMs: packetMs / 3,
          packetBytes,
        }
      }

      return {
        reference: {
          moduleCount,
          overallWidthMm: reference.drawing.overallWidthMm,
          fixtureKind: reference.kind,
          fixtureStatus: reference.status,
        },
        pure,
        fixtures: {
          representative: JSON.stringify(fixtures.representative),
          large: JSON.stringify(fixtures.large),
        },
      }
    },
    { referenceUrl },
  )
}

async function measureUi(page, label) {
  const heap = () => page.evaluate(() => performance.memory?.usedJSHeapSize ?? null)
  const heapBefore = await heap()
  await page.getByRole('button', { name: /^File/ }).click()
  const openStart = Date.now()
  await page.getByRole('button', { name: /^Open…/ }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid^="node-board_"]').length > 0,
    null,
    { timeout: occtTimeout },
  )
  const openMs = Date.now() - openStart
  // The first node appears before the geometry worker has built every part. Wait for the tree's
  // pending spinners to clear so the drag measures a settled scene, not the build in progress.
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid^="node-"] .animate-spin').length === 0,
    null,
    { timeout: occtTimeout },
  )
  const geometryReadyMs = Date.now() - openStart
  const heapAfterOpen = await heap()

  await page.evaluate(() => window.__zimmuViewportProfile?.reset())
  const client = await page.context().newCDPSession(page)
  await client.send('Performance.enable')
  const metricsBefore = (await client.send('Performance.getMetrics')).metrics

  await page.evaluate(() => {
    const frames = []
    let active = true
    const tick = (time) => {
      if (!active) return
      frames.push(time)
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    window.__benchmarkStopFrames = () => {
      active = false
    }
    window.__benchmarkFrames = frames
  })
  const canvasIndex = await page.evaluate(() => {
    const canvases = Array.from(document.querySelectorAll('canvas'))
    let best = 0
    let area = -1
    canvases.forEach((canvas, index) => {
      const rect = canvas.getBoundingClientRect()
      if (rect.width * rect.height > area) {
        area = rect.width * rect.height
        best = index
      }
    })
    return best
  })
  const canvas = page.locator('canvas').nth(canvasIndex)
  const box = await canvas.boundingBox()
  if (box) {
    const centreX = box.x + box.width / 2
    const centreY = box.y + box.height / 2
    await page.mouse.move(centreX, centreY)
    await page.mouse.down()
    for (let step = 0; step < 24; step += 1)
      await page.mouse.move(centreX + step * 4, centreY + Math.sin(step / 3) * 30)
    await page.mouse.up()
  }
  const interaction = await page.evaluate(() => {
    window.__benchmarkStopFrames()
    const frames = window.__benchmarkFrames
    const duration = frames.length > 1 ? frames[frames.length - 1] - frames[0] : 0
    return {
      frames: frames.length,
      durationMs: duration,
      fps: duration > 0 ? ((frames.length - 1) * 1000) / duration : null,
    }
  })
  const metricsAfter = (await client.send('Performance.getMetrics')).metrics
  await client.detach()
  const cdp = {
    scriptMs:
      1000 * (metric(metricsAfter, 'ScriptDuration') - metric(metricsBefore, 'ScriptDuration')),
    layoutMs:
      1000 * (metric(metricsAfter, 'LayoutDuration') - metric(metricsBefore, 'LayoutDuration')),
    recalcStyleMs:
      1000 *
      (metric(metricsAfter, 'RecalcStyleDuration') - metric(metricsBefore, 'RecalcStyleDuration')),
    taskMs: 1000 * (metric(metricsAfter, 'TaskDuration') - metric(metricsBefore, 'TaskDuration')),
  }
  const rawProfile = await page.evaluate(() => window.__zimmuViewportProfile?.sample() ?? null)
  const viewport = rawProfile
    ? {
        drawCalls: rawProfile.drawCalls,
        triangles: rawProfile.triangles,
        meshes: rawProfile.meshes,
        edgeLines: rawProfile.edgeLines,
        frameIntervals: summary(rawProfile.frameIntervals),
        frameCpu: summary(rawProfile.frameCpu),
        rayMs: summary(rawProfile.rayMs),
      }
    : null

  await page.getByRole('button', { name: '+ Board', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('● Unsaved'))
  await page.getByRole('button', { name: /^File/ }).click()
  const saveStart = Date.now()
  await page.getByRole('button', { name: 'Save ⌘S', exact: true }).click()
  await page.waitForFunction(() => document.body.innerText.includes('● Auto-saved'))
  const saveMs = Date.now() - saveStart

  return {
    label,
    openMs,
    geometryReadyMs,
    saveMs,
    heapBefore,
    heapAfterOpen,
    heapGrowthMb:
      heapBefore === null || heapAfterOpen === null
        ? null
        : (heapAfterOpen - heapBefore) / (1024 * 1024),
    interaction,
    cdp,
    viewport,
  }
}

const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort'],
  { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
)
let browser
try {
  await waitForServer()
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PW_CHROMIUM_EXECUTABLE || undefined,
    args: ['--enable-precise-memory-info'],
  })

  const setupPage = await browser.newPage()
  await setupPage.goto(url, { waitUntil: 'domcontentloaded' })
  const measured = await buildFixturesAndPureMetrics(setupPage)
  await setupPage.close()

  const ui = []
  for (const [label, text] of [
    ['kitchenette-19', measured.fixtures.representative],
    ['stress-57', measured.fixtures.large],
  ]) {
    const uiPage = await browser.newPage()
    await uiPage.addInitScript(
      async ({ text: fixtureText, filename }) => {
        const directory = await navigator.storage.getDirectory()
        const handle = await directory.getFileHandle(filename, { create: true })
        const writer = await handle.createWritable()
        await writer.write(fixtureText)
        await writer.close()
        Object.defineProperty(window, 'showOpenFilePicker', {
          configurable: true,
          value: async () => [handle],
        })
      },
      { text, filename: `platform-benchmark-${label}.zimmu` },
    )
    await uiPage.goto(url)
    await expectReady(uiPage)
    ui.push(await measureUi(uiPage, label))
    await uiPage.close()
  }

  const result = {
    generatedAt: new Date().toISOString(),
    reference: measured.reference,
    pure: measured.pure,
    ui,
    caveats: [
      'Pure-path timings are in-page medians of three runs on one Chromium process.',
      'openMs/saveMs are UI wall clock including Playwright polling, not an in-app instrumentation.',
      'Heap growth uses Chrome performance.memory with --enable-precise-memory-info; it is a JS heap figure, not the WASM module RSS.',
      'The 19-module fixture follows the reference facts but is not a site-verified reproduction; the 57-module fixture is a synthetic stress case. Both were opened in the UI.',
      'viewport counters come from the DEV-only hook in src/render/viewport.tsx; CDP durations cover the synthetic drag only.',
    ],
  }
  const output = path.join(root, 'test-results', 'platform-benchmark.json')
  await mkdir(path.dirname(output), { recursive: true })
  await writeFile(output, `${JSON.stringify(result, null, 2)}\n`)
  console.log(JSON.stringify(result, null, 2))
} finally {
  if (browser) await browser.close()
  server.kill('SIGTERM')
}

async function expectReady(page) {
  await page.getByRole('button', { name: '+ Board', exact: true }).waitFor({ timeout: occtTimeout })
}
