import type { Page } from '@playwright/test'
import { expect, openReader, test } from './fixtures'

const rows = (page: Page) => page.getByRole('complementary', { name: 'First pass' }).locator('li[data-mark-id]')
const CLAIM = 'one memory store holds recall steady on long texts'
const METHOD = 'recall is checked on several benchmarks'

// The fake model marks each section's first passage, then suggests a Claim [M1], a Method [M2][M3] and an Idea with no
// citation, which the rules drop.
test('keep a suggested nugget: its quote shows first, it becomes a Nugget note, and a dropped one stays gone after reload', async ({ page, request, paperId }) => {
  await openReader(page, paperId)
  await page.getByRole('tab', { name: 'First pass' }).click()
  const firstPass = page.getByRole('complementary', { name: 'First pass' })
  await firstPass.getByRole('button', { name: 'Mark this paper' }).click()
  await expect(firstPass.getByRole('button', { name: 'Mark again' })).toBeEnabled({ timeout: 60_000 })
  for (let i = 0; i < 3; i++) {
    const row = rows(page).nth(i)
    await row.getByRole('button', { name: 'Keep', exact: true }).click()
    await expect(row.getByText('AI · kept by you')).toBeVisible()
  }

  await page.getByRole('tab', { name: 'Third pass' }).click()
  const panel = page.getByRole('complementary', { name: 'Third pass' })
  await panel.getByRole('button', { name: 'Suggest nuggets' }).click()
  await expect(panel.getByText('AI, from 3 marks you kept')).toBeVisible({ timeout: 60_000 })
  await expect(panel.getByText('no citation')).toHaveCount(0)

  const claim = panel.locator('li', { hasText: CLAIM })
  await expect(claim.locator('blockquote')).toHaveCount(1)
  await claim.getByRole('button', { name: `Keep: ${CLAIM}` }).click()
  await expect(claim.getByText('Kept as a note')).toBeVisible()
  await panel.getByRole('button', { name: `Drop: ${METHOD}` }).click()
  await expect(panel.getByText(METHOD)).toHaveCount(0)

  const notes: { id: string; kind: string; provenance: string; body: string; anchors: unknown[] }[] = await (
    await request.get(`/api/papers/${paperId}/notes`)
  ).json()
  const nugget = notes.find((n) => n.kind === 'nugget')
  expect(nugget).toMatchObject({ provenance: 'llm', body: `Claim: ${CLAIM}` })
  expect(nugget!.anchors.length).toBe(1)

  await page.reload()
  await page.getByRole('tab', { name: 'Third pass' }).click()
  await expect(panel.getByText('Kept as a note')).toBeVisible()
  await expect(panel.getByText(METHOD)).toHaveCount(0)
  await expect(panel.getByText('No new nuggets in this draft. Keep more marks, or suggest again.')).toBeVisible()
  // How you checked the AI here: counted from what the paper keeps (the rules' dropped Idea was never offered).
  await panel.getByText('How you checked the AI here').click()
  await expect(panel.getByText('No quiz yet.')).toBeVisible()
  await expect(panel.getByText(/you kept 3 \(0 recoloured\) and dropped 0\.$/)).toBeVisible()
  await expect(panel.getByText('Drafts: you dropped 1 of 2 lines offered.')).toBeVisible()

  await page.getByRole('tab', { name: 'Notes' }).click()
  await expect(page.locator(`article.note[data-note-id="${nugget!.id}"] .note-kind`)).toHaveText('Nugget')
})
