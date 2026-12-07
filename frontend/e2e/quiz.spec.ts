import type { Page } from '@playwright/test'
import { expect, openReader, pickLens, test } from './fixtures'

const QUESTION = 'What problem does this section address?' // the fake model's one question
const INTRO = '1 Introduction'

async function openQuiz(page: Page, paperId: string) {
  await openReader(page, paperId)
  await page.getByRole('tab', { name: 'Quiz' }).click()
  return page.getByRole('complementary', { name: 'Quiz' })
}

// A click, then a retrying assertion: the tick is shown once the optimistic update lands, a moment after the click.
async function tick(page: Page, title: string) {
  const box = sectionRow(page, title).getByRole('checkbox', { name: `Read ${title}` })
  await box.click()
  await expect(box).toBeChecked()
}

const sectionRow = (page: Page, title: string) =>
  page.getByRole('list', { name: 'Quiz sections' }).locator('li', { has: page.getByRole('checkbox', { name: `Read ${title}` }) })

async function askAndCheck(page: Page, title: string, answer: string) {
  const row = sectionRow(page, title)
  await tick(page, title)
  await row.getByRole('button', { name: 'Quiz me' }).click()
  await expect(row.getByText(QUESTION)).toBeVisible({ timeout: 30_000 })
  await row.getByRole('textbox', { name: 'Your answer' }).fill(answer)
  await row.getByRole('button', { name: 'Check' }).click()
  await expect(row.getByText(/^✗ Missed: /)).toBeVisible({ timeout: 30_000 })
  return row
}

test('a ticked section is quizzed, the answer is checked with quotes, and a quote jumps to its page', async ({ page, paperId }) => {
  await openQuiz(page, paperId)
  const row = await askAndCheck(page, INTRO, 'Highlights that anchor notes to passages')

  // The fake check keeps a Got and a Missed line, each quoting the section's first passage; its junk line is dropped.
  await expect(row.getByText(/^✓ Got: /)).toBeVisible()
  await expect(row.getByText(/^✗ Missed: /)).toBeVisible()
  await expect(row.getByText('You: Highlights that anchor notes to passages')).toBeVisible()
  await row.getByRole('button', { name: 'Go to page 1' }).last().click()
  await expect(page.locator('.pdf-page[data-page="1"] .chunk-flash').first()).toBeInViewport()

  // Kept after a reload: the round, its answer and its check come back from the server.
  await page.reload()
  await page.getByRole('tab', { name: 'Quiz' }).click()
  await expect(sectionRow(page, INTRO).getByText(/^✗ Missed: /)).toBeVisible()
})

test('Save Q&A to notes adds a Q&A note with the question and the answer', async ({ page, paperId }) => {
  await openQuiz(page, paperId)
  const row = await askAndCheck(page, INTRO, 'Anchoring notes')
  await row.getByRole('button', { name: 'Save Q&A to notes' }).click()
  await expect(row.getByRole('button', { name: 'Save Q&A to notes' })).toBeDisabled()

  await page.getByRole('tab', { name: 'Notes' }).click()
  const panel = page.locator('.reader-panel [role="tabpanel"][data-state="active"]')
  await expect(panel.getByText('Questions asked by the quiz; answers are yours.')).toBeVisible()
  await expect(panel).toContainText(QUESTION)
  await expect(panel).toContainText('Anchoring notes')
})

test('Guided reading folds the Lens brief until its sections are ticked', async ({ page, paperId }) => {
  await openReader(page, paperId)
  await page.getByRole('tab', { name: 'Lens' }).click()
  const lens = page.getByRole('complementary', { name: 'Lens' })
  const card = lens.locator('.brief-card')
  await pickLens(page, 'Key ideas')
  await card.getByRole('button', { name: 'Generate brief' }).click()
  await expect(card.locator('.brief-text')).toHaveText('Fake answer: the method is described here [C1].')

  // On: the brief (Key ideas covers the introduction) folds until that section is ticked.
  await page.getByRole('tab', { name: 'Quiz' }).click()
  await page.getByRole('switch', { name: 'Guided reading' }).click()
  await page.getByRole('tab', { name: 'Lens' }).click()
  await expect(lens.getByText(/This brief covers sections you haven.t ticked yet \(1 left\)/)).toBeVisible()
  await expect(card).toHaveCount(0)

  await page.getByRole('tab', { name: 'Quiz' }).click()
  await tick(page, INTRO)
  await page.getByRole('tab', { name: 'Lens' }).click()
  await expect(card.locator('.brief-text')).toHaveText('Fake answer: the method is described here [C1].')
})

test('an unticked section has no Quiz me; Ask your own fills the chat box without sending', async ({ page, paperId }) => {
  await openQuiz(page, paperId)
  const row = sectionRow(page, INTRO)
  await expect(row.getByText('Read it in the PDF, then tick it.')).toBeVisible()
  await expect(row.getByRole('button', { name: 'Quiz me' })).toHaveCount(0)

  await tick(page, INTRO)
  await row.getByRole('button', { name: /Ask your own/ }).click()
  await expect(page.getByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('textbox', { name: 'Question' })).toHaveValue(`About "${INTRO}": `)
  await expect(page.locator('article.chat-answer')).toHaveCount(0)
})
