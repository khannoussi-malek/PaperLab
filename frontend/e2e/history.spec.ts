import type { Page } from '@playwright/test'
import { addNote, expect, openFold, openReader, pickTool, resultsLoaded, test } from './fixtures'

async function paperHistory(page: Page) {
  await pickTool(page, 'Edit details…')
  return page.getByRole('dialog', { name: 'Edit details' }).getByRole('region', { name: 'History' })
}

test("a paper's History keeps each version of a note, and deleting the note erases its words", async ({ page, request, paperId }) => {
  await addNote(request, paperId, 1, 'first wording')
  const [note] = await (await request.get(`/api/papers/${paperId}/notes`)).json()
  expect((await request.patch(`/api/notes/${note.id}`, { data: { body: 'second wording' } })).ok()).toBe(true)

  await openReader(page, paperId)
  let lines = (await paperHistory(page)).getByRole('listitem')
  await expect(lines.filter({ hasText: 'You edited a note' })).toContainText('second wording')
  await expect(lines.filter({ hasText: 'You added a note' })).toContainText('first wording')
  await page.keyboard.press('Escape')

  expect((await request.delete(`/api/notes/${note.id}`)).status()).toBe(204)
  await page.reload()
  await openReader(page, paperId)
  lines = (await paperHistory(page)).getByRole('listitem')
  await expect(lines.filter({ hasText: 'You deleted a note' })).toHaveCount(1)
  await expect(page.getByText(/first wording|second wording/)).toHaveCount(0)
  const answer = await (await request.get(`/api/papers/${paperId}/history`)).text()
  expect(answer).not.toMatch(/first wording|second wording/)
})

test("a result's History shows a decision and the one that replaced it, newest first", async ({ page, request, workspaceId }) => {
  const runs = `/api/workspaces/${workspaceId}/search/runs`
  // arxiv only: the fake stack has no fixtures for some sources, so a run over every source never exhausts.
  const started = await request.post(runs, { data: { query: 'bert', sources: ['arxiv'] } })
  expect(started.status()).toBe(201)
  const { id } = await started.json()
  await expect
    .poll(async () => (await (await request.get(`${runs}/${id}`)).json()).status, { timeout: 60_000 })
    .toBe('exhausted')
  await page.goto(`/#/workspaces/${workspaceId}?tab=search`)
  await resultsLoaded(page)

  const row = page.locator('[data-slot="context-menu-trigger"]', { hasText: /pagination fixture 1/i })
  await row.click()
  const panel = page.getByLabel('Result preview')
  await openFold(panel, 'History')
  const history = panel.getByRole('region', { name: 'History' })
  await expect(history).toContainText('Nothing recorded yet.')

  for (const status of ['Relevant', 'Maybe']) {
    await row.getByRole('button', { name: 'Result actions' }).click()
    await page.getByRole('menuitem', { name: status, exact: true }).click()
    await expect(row.getByText(status, { exact: true })).toBeVisible()
  }
  // The open fold refreshes by itself.
  await expect(history.getByRole('listitem')).toHaveText([/You marked it maybe/, /You marked it relevant/])
})
