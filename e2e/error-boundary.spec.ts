import { test, expect } from '@playwright/test'

const OCCT_READY_TIMEOUT = 120_000

// React.lazy caches a rejected import for the lifetime of the page, so a browser is the only place
// that can prove the chunk-load path: abort the BOM module once, confirm the panel boundary kept
// the shell alive, then reload with the route open again to prove recovery.
test('a failed lazy chunk is contained to the panel, and Reload recovers', async ({ page }) => {
  let blocked = true
  await page.route(/\/src\/ui\/BomModal\.tsx(\?|$)/, (route) =>
    blocked ? route.abort('failed') : route.continue(),
  )
  await page.goto('/')
  await expect(page.getByRole('button', { name: '+ Board' })).toBeEnabled({
    timeout: OCCT_READY_TIMEOUT,
  })

  await page.getByRole('button', { name: /^File/ }).click()
  await page.getByRole('button', { name: /Cutting List/ }).click()

  const fallback = page.getByRole('alert', { name: 'Panel error' })
  await expect(fallback).toContainText('A new version may be available')
  await expect(page.getByTestId('bom-panel')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '+ Board' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^File/ })).toBeVisible()

  blocked = false
  await fallback.getByRole('button', { name: 'Reload' }).click()
  await expect(page.getByRole('alert', { name: 'Panel error' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '+ Board' })).toBeEnabled({
    timeout: OCCT_READY_TIMEOUT,
  })
})
