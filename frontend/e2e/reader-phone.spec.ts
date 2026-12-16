import { expect, openReader, test } from './fixtures'

test('on a phone the pages take the width, and the side panel covers them until ← Paper', async ({ page, paperId }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openReader(page, paperId)
  const pages = page.locator('.pdf-page[data-page="1"]')
  expect((await pages.boundingBox())!.width).toBeGreaterThan(300)
  const panel = page.locator('.reader-panel')
  await expect(panel).toBeHidden()

  await page.getByRole('button', { name: 'Notes, chat and more' }).click()
  await expect(panel).toBeVisible()
  const box = (await panel.boundingBox())!
  expect(box.width).toBeGreaterThan(380) // the whole window, not a 320 px column
  await expect(page.getByRole('button', { name: 'Resize panel' })).toBeHidden()

  await page.getByRole('button', { name: '← Paper' }).click()
  await expect(panel).toBeHidden()
  await expect(pages).toBeInViewport()

  // The keyboard's skip link opens the panel and lands on its tabs, not on nothing.
  await page.getByRole('button', { name: 'Skip to side panel' }).focus()
  await page.keyboard.press('Enter')
  await expect(panel).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Notes' })).toBeFocused()
})

test("the back link returns to the page the reader was opened from, named after it", async ({ page, paperId, workspaceId, workspaceName }) => {
  await page.goto(`/#/workspaces/${workspaceId}`)
  await expect(page.getByRole('heading', { name: workspaceName })).toBeVisible()
  await page.evaluate((id) => (window.location.hash = `#/papers/${id}`), paperId)
  const back = page.getByRole('link', { name: `← ${workspaceName}` })
  await expect(back).toBeVisible()
  await back.click()
  await expect(page).toHaveURL(new RegExp(`#/workspaces/${workspaceId}`))
})

test('opened straight from a link, the reader goes back to the Library', async ({ page, paperId }) => {
  await openReader(page, paperId)
  await expect(page.getByRole('link', { name: '← Library' })).toHaveAttribute('href', '#/')
})
