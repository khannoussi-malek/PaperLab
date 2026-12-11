import { expect, openFold, openReader, openView, test } from './fixtures'

// Parallel-safe (D51): each test uses its own fixture paper(s), never a shared one; nothing here touches a setting.

test('sets a pass and a decision in the Read tab, and shows the chip after a reload', async ({ page, paperId, secondPaperId }) => {
  await openReader(page, paperId)
  await page.getByRole('button', { name: 'Reading: Not started' }).click()
  const pass1 = page.getByRole('region', { name: 'Finish pass 1' })
  await pass1.getByRole('button', { name: 'Mark pass 1 done' }).click()
  await pass1.getByRole('button', { name: 'Later' }).click()
  await expect(pass1.getByRole('button', { name: 'Later' })).toHaveAttribute('aria-pressed', 'true')
  await openView(page, 'Second pass')
  await page.getByRole('region', { name: 'Finish pass 2' }).getByRole('button', { name: 'Mark pass 2 done' }).click()
  await expect(page.getByRole('button', { name: 'Reading: Pass 2 · Later' })).toBeVisible()
  await expect(page.getByRole('tablist', { name: 'Passes' }).getByRole('tab', { name: 'Second pass, done' })).toBeVisible()

  await page.goto('/#/')
  await expect(page.locator(`li.paper-row[data-paper-id="${paperId}"] .reading-chip`)).toHaveText('Reading: Pass 2 · Later')
  await expect(page.locator(`li.paper-row[data-paper-id="${secondPaperId}"] .reading-chip`)).toHaveCount(0)
})

test('filters the library by reading state, and the menu sets it too', async ({ page, request, paperId, secondPaperId }) => {
  await expect(await request.put(`/api/papers/${paperId}/reading`, { data: { reading_pass: 2, triage: 'later' } })).toBeOK()
  await page.goto('/#/')

  await page.getByRole('combobox', { name: 'Reading' }).click()
  await page.getByRole('option', { name: 'Later', exact: true }).click()
  await expect(page.locator(`li.paper-row[data-paper-id="${paperId}"]`)).toBeVisible()
  await expect(page.locator(`li.paper-row[data-paper-id="${secondPaperId}"]`)).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Reading' }).click()
  await page.getByRole('option', { name: 'All papers' }).click()

  await page.locator(`li.paper-row[data-paper-id="${secondPaperId}"]`).getByRole('button', { name: 'Paper actions' }).click()
  await page.getByRole('menuitem', { name: 'Reading' }).click()
  await page.getByRole('menuitemradio', { name: 'Drop' }).click()
  await expect(page.locator(`li.paper-row[data-paper-id="${secondPaperId}"] .reading-chip`)).toHaveText('Reading: Dropped')

  await page.getByRole('combobox', { name: 'Reading' }).click()
  await page.getByRole('option', { name: 'Not read yet' }).click()
  // Q1 (b): pass 0 and not dropped. paperId is pass 2 (not unread); secondPaperId is dropped (not "unread" either).
  // Scoped to the two fixture papers, not the whole list (D51): the shared dev library has other, real papers
  // that have never had a reading pass or decision set, which also count as "not read yet" under this filter.
  await expect(page.locator(`li.paper-row[data-paper-id="${paperId}"]`)).toHaveCount(0)
  await expect(page.locator(`li.paper-row[data-paper-id="${secondPaperId}"]`)).toHaveCount(0)
})

test('shows the pass on the graph panel', async ({ page, request, paperId }) => {
  await expect(await request.put(`/api/papers/${paperId}/reading`, { data: { reading_pass: 2 } })).toBeOK()

  await page.goto('/#/graph')

  await expect(page.locator(`.graph-paper[data-paper-id="${paperId}"]`)).toContainText('Pass 2')
})

test('the chip opens Read from the keyboard, a pass is marked done, and Open References shows Related', async ({ page, secondPaperId }) => {
  await openReader(page, secondPaperId)
  await page.getByRole('button', { name: 'Reading: Not started' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('tablist', { name: 'Passes' }).getByRole('tab', { name: 'First pass' })).toHaveAttribute('data-state', 'active')

  await page.getByRole('button', { name: 'Mark pass 1 done' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Reading: Pass 1' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Finish pass 1' }).getByRole('button', { name: 'Undo' })).toBeVisible()

  const pass1 = page.getByRole('complementary', { name: 'First pass' })
  await openFold(pass1)
  await pass1.getByRole('button', { name: 'Open References' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#reader-panel-tabs').getByRole('tab', { name: 'Related' })).toHaveAttribute('aria-selected', 'true')
})
