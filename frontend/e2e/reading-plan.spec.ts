import { expect, openReader, test } from './fixtures'

const QUESTION = 'What does the method assume about its inputs?'

// The fake model lists "prior work on this topic [R1]", "basic probability (no source)" and one question; the fake
// discovery provider gives the fixture paper three cited references (see references.spec.ts). The paper is uploaded
// for this test and deleted after it, and its plan items go with it.
test('background points to the paper’s own references; a look-up and a kept question show in the Quiz tab', async ({ page, paperId }) => {
  await openReader(page, paperId)
  await page.getByRole('tab', { name: 'First pass' }).click()
  const panel = page.getByRole('complementary', { name: 'First pass' })

  // Pointers need the reference list: fetch it first, then list.
  await panel.getByRole('button', { name: 'Fetch references' }).click()
  // The line goes once the cited references have landed (the button only says Fetching… meanwhile).
  await expect(panel.getByText("Pointers come from the paper's reference list.")).toHaveCount(0, { timeout: 30_000 })
  await panel.getByRole('button', { name: 'List background' }).click()
  await expect(panel.getByRole('button', { name: 'List again' })).toBeEnabled({ timeout: 60_000 })

  const pointer = panel.getByTitle('cited by this paper')
  await expect(pointer).toBeVisible()
  await expect(panel.getByText('no source found')).toBeVisible()
  // The optimistic update lands a tick after the click (it first cancels the plan's refetch), so wait for it.
  const lookUp = panel.getByRole('radiogroup', { name: 'prior work on this topic' }).getByRole('radio', { name: 'look up' })
  await lookUp.click()
  await expect(lookUp).toBeChecked()

  await panel.getByRole('button', { name: `Keep: ${QUESTION}` }).click()

  await page.getByRole('tab', { name: 'Quiz' }).click()
  const quiz = page.getByRole('complementary', { name: 'Quiz' })
  await expect(quiz.getByText('Your plan · 1 look-up · 1 question')).toBeVisible()
  await quiz.getByRole('button', { name: `Ask: ${QUESTION}` }).click()
  await expect(page.getByRole('textbox', { name: 'Question' })).toHaveValue(QUESTION)

})
