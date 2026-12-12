import { addPapersVia, expect, openWorkspaceView, test } from './fixtures'

test('an old tree link opens Systematic review on step 1, showing the tree; Results goes back to the list', async ({ page, workspaceId }) => {
  await page.goto(`/#/workspaces/${workspaceId}?tab=tree`)
  await expect(page.getByRole('tab', { name: 'Systematic review' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: /^Search & screen/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: /^Snowball tree/ })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tablist', { name: 'Step 1 view' }).getByRole('tab', { name: 'Results' }).click()
  await expect(page).toHaveURL(/tab=search/)
  await expect(page.getByLabel('Search query')).toBeVisible()
})

test('Systematic review reopens the step last shown', async ({ page, workspaceId }) => {
  await page.goto(`/#/workspaces/${workspaceId}`)
  await openWorkspaceView(page, 'PRISMA report')
  await openWorkspaceView(page, 'Notes')
  await page.getByRole('tab', { name: 'Systematic review' }).click()
  await expect(page.getByRole('tab', { name: /^PRISMA report/ })).toHaveAttribute('aria-selected', 'true')
})

test('a dialog opened from Add papers closes back to a page that still takes clicks', async ({ page }) => {
  await page.goto('/')
  await addPapersVia(page, 'Find by DOI or title')
  await expect(page.getByRole('dialog', { name: 'Find papers' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Check an idea' }).click()
  await expect(page.getByRole('dialog', { name: 'Check an idea' }).getByLabel('Paste an idea or an abstract')).toBeVisible()
})
