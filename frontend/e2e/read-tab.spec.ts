import { expect, openReader, test } from './fixtures'

// The paper's side panel: five choices, and the three passes in one Read tab that opens on the reader's next pass.
test('Read walks the passes: mark the paper, keep three marks, mark pass 1 done, and Read opens on the second pass', async ({ page, paperId }) => {
  await openReader(page, paperId)
  const tabs = page.locator('#reader-panel-tabs')
  await expect(tabs.getByRole('tab')).toHaveText(['Notes', 'Chat', 'Read', 'Related'])
  await expect(tabs.getByRole('button', { name: 'More' })).toBeVisible()

  await page.getByRole('button', { name: 'Reading: Not started' }).click()
  const passes = page.getByRole('tablist', { name: 'Passes' })
  await expect(passes.getByRole('tab', { name: 'First pass' })).toHaveAttribute('data-state', 'active')
  const panel = page.getByRole('complementary', { name: 'First pass' })
  // The extras start folded: the main job is the marks.
  await expect(panel.getByRole('heading', { name: 'What this paper assumes' })).toBeHidden()

  await panel.getByRole('button', { name: 'Mark this paper' }).click()
  await expect(panel.getByRole('button', { name: 'Mark again' })).toBeEnabled({ timeout: 60_000 })
  for (let i = 0; i < 3; i++) await panel.locator('li[data-mark-id]').nth(i).getByRole('button', { name: 'Keep', exact: true }).click()
  await expect(panel.getByText(/· 3 kept/)).toBeVisible()

  await panel.getByRole('button', { name: 'Mark pass 1 done' }).click()
  await expect(page.getByRole('button', { name: 'Reading: Pass 1' })).toBeVisible()
  await expect(passes.getByRole('tab', { name: 'First pass, done' })).toBeVisible()

  // Away and back: Read reopens where the reader left it; the chip opens the next pass.
  await tabs.getByRole('tab', { name: 'Notes' }).click()
  await tabs.getByRole('tab', { name: 'Read' }).click()
  await expect(passes.getByRole('tab', { name: 'First pass, done' })).toHaveAttribute('data-state', 'active')
  await page.getByRole('button', { name: 'Reading: Pass 1' }).click()
  await expect(passes.getByRole('tab', { name: 'Second pass' })).toHaveAttribute('data-state', 'active')
  await expect(page.getByRole('complementary', { name: 'Quiz' })).toBeVisible()
})
