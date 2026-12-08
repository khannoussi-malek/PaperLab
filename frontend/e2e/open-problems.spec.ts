import type { Page } from '@playwright/test'
import { expect, openReader, test } from './fixtures'

const rows = (page: Page) => page.getByRole('complementary', { name: 'First pass' }).locator('li[data-mark-id]')
const CLAIM = 'one memory store holds recall steady on long texts'
const QUESTION = 'does this hold beyond the setting the paper tested?'

// The fake model marks each section's first passage and suggests a Claim nugget from [M1]. It then drafts one open
// problem citing the inputs it was sent, plus a line with no citation, which the rules drop.
test('draft open problems from a kept nugget: the input shows first, a kept one is a Future work note, and the handout holds both', async ({ page, request, paperId }) => {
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
  await panel.getByRole('button', { name: `Keep: ${CLAIM}` }).click({ timeout: 60_000 })
  await expect(panel.getByText('Kept as a note')).toBeVisible()

  await panel.getByRole('button', { name: 'Draft open problems' }).click()
  const line = panel.locator('li', { hasText: QUESTION })
  await expect(line).toBeVisible({ timeout: 60_000 })
  await expect(panel.getByText('a question with no citation')).toHaveCount(0)
  await expect(line.locator('blockquote').first()).toContainText(CLAIM)
  await line.getByRole('button', { name: `Keep: ${QUESTION}` }).click()
  await expect(line.getByText('Kept as a note')).toBeVisible()

  const notes: { id: string; kind: string; provenance: string; body: string; anchors: unknown[] }[] = await (
    await request.get(`/api/papers/${paperId}/notes`)
  ).json()
  const problem = notes.find((n) => n.kind === 'future_work')
  expect(problem).toMatchObject({ provenance: 'llm', body: `${QUESTION}\nFrom: Claim: ${CLAIM}` })
  expect(problem!.anchors.length).toBeGreaterThan(0)

  // The handout holds the kept nugget and the kept open problem, each under its own heading.
  const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('link', { name: 'Handout' }).click()])
  expect(download.suggestedFilename()).toMatch(/-handout\.md$/)
  const handout = await (await request.get(`/api/papers/${paperId}/handout.md`)).text()
  expect(handout).toContain(`## Nuggets\n\n- Claim: ${CLAIM} (p. `)
  expect(handout).toContain(`## Open problems\n\n- ${QUESTION}`)

  await page.reload()
  await page.getByRole('tab', { name: 'Third pass' }).click()
  await expect(panel.locator('li', { hasText: QUESTION }).getByText('Kept as a note')).toBeVisible()
  await page.getByRole('tab', { name: 'Notes' }).click()
  await expect(page.locator(`article.note[data-note-id="${problem!.id}"] .note-kind`)).toHaveText('Future work')
})
