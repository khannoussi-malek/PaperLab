import type { APIRequestContext } from '@playwright/test'
import { expect, openReader, test } from './fixtures'

const QUESTION = 'What does the method assume about its inputs?'

async function clearPlan(request: APIRequestContext, paperId: string) {
  const plan = await (await request.get(`/api/papers/${paperId}/plan`)).json()
  for (const item of plan.items as { id: string }[]) await request.delete(`/api/plan/${item.id}`)
}

// The fake model lists "prior work on this topic [R1]", "basic probability (no source)" and one question; the fake
// discovery provider gives the fixture paper three cited references (see references.spec.ts).
test('background points to the paper’s own references; a look-up and a kept question show in the Quiz tab', async ({ page, request, paperId }) => {
  await clearPlan(request, paperId)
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

  const suggested = panel.getByRole('listitem').filter({ hasText: QUESTION })
  await suggested.getByRole('button', { name: 'Keep', exact: true }).click()

  await page.getByRole('tab', { name: 'Quiz' }).click()
  const quiz = page.getByRole('complementary', { name: 'Quiz' })
  await expect(quiz.getByText('Your plan · 1 look-up · 1 question')).toBeVisible()
  await quiz.getByRole('button', { name: 'Ask ↗' }).click()
  await expect(page.getByRole('textbox', { name: 'Question' })).toHaveValue(QUESTION)

  await clearPlan(request, paperId)
})
