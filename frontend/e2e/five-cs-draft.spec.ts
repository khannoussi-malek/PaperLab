import type { Page } from '@playwright/test'
import { expect, openReader, test, openView } from './fixtures'

const rows = (page: Page) => page.getByRole('complementary', { name: 'First pass' }).locator('li[data-mark-id]')

// The fake model marks each section's first passage, then drafts Category [M1], Context [M2], Correctness [M3] and
// Contributions [M1][M3], plus a Clarity line the rules drop.
test('a five Cs draft from kept marks: a citation flashes its mark, kept lines save as an AI five Cs note', async ({ page, request, paperId }) => {
  await openReader(page, paperId)
  await openView(page, 'First pass', { fold: true })
  const panel = page.getByRole('complementary', { name: 'First pass' })
  await panel.getByRole('button', { name: 'Mark this paper' }).click()
  await expect(panel.getByRole('button', { name: 'Mark again' })).toBeEnabled({ timeout: 60_000 })
  await expect(panel.getByText('Keep at least 3 marks to draft the five Cs.')).toBeVisible()

  for (let i = 0; i < 3; i++) {
    const row = rows(page).nth(i)
    await row.getByRole('button', { name: 'Keep', exact: true }).click()
    await expect(row.getByText('AI · kept by you')).toBeVisible()
  }

  await panel.getByRole('button', { name: 'Draft from my marks' }).click()
  await expect(panel.getByText('AI, from 3 marks you kept')).toBeVisible({ timeout: 60_000 })
  for (const label of ['Category', 'Context', 'Correctness', 'Contributions']) {
    await expect(panel.getByRole('button', { name: `Keep: ${label}` })).toBeVisible()
  }
  await expect(panel.getByText('yours: how did it read?')).toBeVisible()

  // The check: a citation shows the mark it rests on.
  await panel.getByRole('button', { name: '[M1] Show mark' }).first().click()
  await expect(page.locator('.pdf-page .chunk-flash').first()).toBeInViewport()

  const save = panel.getByRole('button', { name: 'Save kept lines as a five Cs note' })
  await expect(save).toBeDisabled()
  await panel.getByRole('button', { name: 'Keep: Category' }).click()
  await panel.getByRole('button', { name: 'Keep: Contributions' }).click()
  await save.click()
  await expect(panel.getByText('Saved as a five Cs note.')).toBeVisible()

  const notes: { id: string; kind: string; provenance: string; body: string }[] = await (
    await request.get(`/api/papers/${paperId}/notes`)
  ).json()
  const note = notes.find((n) => n.kind === 'five_cs')
  expect(note).toMatchObject({ provenance: 'llm' })
  expect(note!.body).toMatch(/^Category: \S.*\nContext:\nCorrectness:\nContributions: \S.*\nClarity:$/)

  await page.getByRole('tab', { name: 'Notes' }).click()
  await expect(page.locator(`article.note[data-note-id="${note!.id}"] .provenance-badge`)).toHaveText('AI')
})
