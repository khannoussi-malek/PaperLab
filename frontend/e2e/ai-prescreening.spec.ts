import type { APIRequestContext, Page } from '@playwright/test'
import { expect, openFold, openSearchSetup, resultsLoaded, test } from './fixtures'

// The fake model rates by a stable hash of the title: fixture 1 include (4), 2 exclude (2), 3 unsure (3).
async function searchAndWait(page: Page, request: APIRequestContext, workspaceId: string) {
  // arxiv only: the fake stack has no fixtures for bioRxiv/medRxiv, so a run over every source never exhausts.
  const started = await request.post(`/api/workspaces/${workspaceId}/search/runs`, {
    data: { query: 'bert', sources: ['arxiv'] },
  })
  expect(started.status()).toBe(201)
  const { id: runId } = await started.json()
  await expect
    .poll(async () => (await (await request.get(`/api/workspaces/${workspaceId}/search/runs/${runId}`)).json()).status, {
      timeout: 60_000,
    })
    .toBe('exhausted')
  await page.goto(`/#/workspaces/${workspaceId}?tab=search`)
  await resultsLoaded(page)
}

function row(page: Page, title: string) {
  return page.locator('[data-slot="context-menu-trigger"]', { hasText: new RegExp(title, 'i') })
}

test('AI pre-screening scores hits, shows why, and Accept makes the decision', async ({ page, request, workspaceId }) => {
  await searchAndWait(page, request, workspaceId)
  await openSearchSetup(page)
  await openFold(page.locator('main'), 'Screening criteria')
  await page.getByLabel('Research question').fill('How is pagination tested?')
  await page.getByLabel('Include when…').fill('Studies of pagination')
  await page.getByRole('button', { name: 'Save criteria' }).click()
  page.on('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Suggest with AI' }).click()
  await expect(page.getByText('Suggestions stopped')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Suggest with AI' })).toBeVisible({ timeout: 30_000 })

  await page.getByLabel('Sort results').selectOption('ai')
  const first = row(page, 'paperlab pagination fixture 1')
  const second = row(page, 'paperlab pagination fixture 2')
  await expect(page.locator('[data-slot="context-menu-trigger"]').first()).toContainText(/fixture 1/i)
  await expect(first.getByText('AI: include 4/5')).toBeVisible() // the row's one status; the rest is in the side panel

  await first.click()
  await page.getByRole('button', { name: 'Why' }).click()
  const panel = page.getByLabel('Result preview')
  await expect(panel.getByText(/“.+”/)).toBeVisible()
  await expect(panel.getByText('Suggests: include')).toBeVisible()
  await expect(panel.getByText('Score 4/5')).toBeVisible()

  // Below lg there is no side panel: the row's menu says the same and can accept too.
  await page.setViewportSize({ width: 800, height: 900 })
  await expect(panel).toBeHidden()
  await first.getByRole('button', { name: 'Result actions' }).click()
  await expect(page.getByRole('menu')).toContainText('AI suggests: include · 4/5')
  await page.getByRole('menuitem', { name: 'Accept AI suggestion' }).click()
  await expect(first.getByText('Relevant', { exact: true })).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 720 })

  await page.getByRole('checkbox', { name: /^Select paperlab pagination fixture 2/i }).check()
  await page.getByRole('button', { name: 'Accept AI suggestions' }).click()
  await expect(second.getByText('Not relevant', { exact: true })).toBeVisible()
})
