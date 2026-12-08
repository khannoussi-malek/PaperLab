import type { Page } from '@playwright/test'
import { expect, openReader, test } from './fixtures'

async function openFirstPass(page: Page, paperId: string) {
  await openReader(page, paperId)
  await page.getByRole('tab', { name: 'First pass' }).click()
  return page.getByRole('complementary', { name: 'First pass' })
}

const rows = (page: Page) => page.getByRole('complementary', { name: 'First pass' }).locator('li[data-mark-id]')
const underlines = (page: Page) => page.locator('.pdf-page [data-mark-id]')

// The fake model marks each section's first passage: a claim and, when the passage is long enough, an evidence line.
async function markPaper(page: Page, paperId: string) {
  const panel = await openFirstPass(page, paperId)
  await panel.getByRole('button', { name: 'Mark this paper' }).click()
  await expect(panel.getByRole('button', { name: 'Mark again' })).toBeEnabled({ timeout: 60_000 })
  await expect(rows(page).first()).toBeVisible()
  return panel
}

test('marking a paper shows marks in the tab and as underlines; keep one, drop another', async ({ page, paperId }) => {
  await markPaper(page, paperId)
  await expect(underlines(page).first()).toBeAttached()
  const count = await rows(page).count()
  expect(count).toBeGreaterThan(1)

  const first = rows(page).first()
  const keptId = await first.getAttribute('data-mark-id')
  await first.getByRole('button', { name: 'Keep', exact: true }).click()
  await expect(first.getByText('AI · kept by you')).toBeVisible()
  await expect(page.locator(`.pdf-page [data-mark-id="${keptId}"]`).first()).toHaveCSS('border-bottom-style', 'solid')

  const second = rows(page).nth(1)
  const droppedId = await second.getAttribute('data-mark-id')
  await expect(page.locator(`.pdf-page [data-mark-id="${droppedId}"]`).first()).toHaveCSS('border-bottom-style', 'dashed')
  await second.getByRole('button', { name: 'Drop', exact: true }).click()
  await expect(page.locator(`[data-mark-id="${droppedId}"]`)).toHaveCount(0)

  // Kept after a reload, and a dropped mark stays gone.
  await page.reload()
  await page.getByRole('tab', { name: 'First pass' }).click()
  await expect(rows(page)).toHaveCount(count - 1)
})

test('the layer switch hides and shows the underlines, and is remembered', async ({ page, paperId }) => {
  const panel = await markPaper(page, paperId)
  const layer = panel.getByRole('switch', { name: 'Show marks on the PDF' })
  await layer.click()
  await expect(underlines(page)).toHaveCount(0)

  await page.reload()
  await page.getByRole('tab', { name: 'First pass' }).click()
  await expect(rows(page).first()).toBeVisible()
  await expect(underlines(page)).toHaveCount(0)

  await page.getByRole('switch', { name: 'Show marks on the PDF' }).click()
  await expect(underlines(page).first()).toBeAttached()
})

test('a quote jumps to its passage, and an underline opens the tab on its mark', async ({ page, paperId }) => {
  await markPaper(page, paperId)
  const first = rows(page).first()
  const id = await first.getAttribute('data-mark-id')
  await first.getByRole('button', { name: /^“/ }).click()
  await expect(page.locator('.pdf-page .chunk-flash').first()).toBeInViewport()

  // The underline sits under the text layer (so text stays selectable): click where it is drawn, as a reader does.
  await page.getByRole('tab', { name: 'Notes' }).click()
  const line = page.locator(`.pdf-page [data-mark-id="${id}"]`).first()
  await line.scrollIntoViewIfNeeded()
  const box = await line.boundingBox()
  if (!box) throw new Error('the underline has no box')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(page.getByRole('tab', { name: 'First pass' })).toHaveAttribute('data-state', 'active')
  await expect(page.locator(`li[data-mark-id="${id}"]`)).toBeFocused()
})
