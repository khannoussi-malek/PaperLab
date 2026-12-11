import { expect, openReader, test, openView } from './fixtures'

const TEXT = 'both papers stand on the same ground'

// The fake model links the two papers' first passages with one Agrees line, quoting both, plus a line with no quotes,
// which the rules drop. Both fixture papers are copies of one PDF, so either quote is found in its paper.
test('compare two papers: a kept typed link shows both quotes, lists under Kept links, and the graph shows its kind', async ({
  page,
  request,
  paperId,
  secondPaperId,
  workspaceId,
  workspaceName,
}) => {
  for (const id of [paperId, secondPaperId]) {
    expect((await request.put(`/api/workspaces/${workspaceId}/papers/${id}`)).status()).toBe(204)
  }
  await openReader(page, paperId)
  await openView(page, 'Third pass', { fold: true })
  const panel = page.getByRole('complementary', { name: 'Third pass' })
  await panel.getByLabel('Compare with').selectOption(secondPaperId)
  await panel.getByRole('button', { name: 'Compare' }).click()
  await expect(panel.getByText(/^AI, compared with /)).toBeVisible({ timeout: 60_000 })
  await expect(panel.getByText('a link with no quotes')).toHaveCount(0)

  const line = panel.locator('li', { hasText: TEXT })
  await expect(line.locator('blockquote')).toHaveCount(2)
  await line.getByRole('button', { name: `Keep: ${TEXT}` }).click()
  await expect(line.getByText('Kept as a link')).toBeVisible()
  const kept = panel.getByRole('list', { name: 'Kept links' })
  await expect(kept.getByText('Agrees')).toBeVisible()
  await expect(kept.locator('blockquote')).toHaveCount(2)

  const typed: { kind: string; provenance: string; other_id: string }[] = await (
    await request.get(`/api/papers/${secondPaperId}/links/typed`)
  ).json()
  expect(typed).toEqual([expect.objectContaining({ kind: 'agrees', provenance: 'llm', other_id: paperId })])

  await page.goto('/')
  await page.getByRole('link', { name: 'Graph' }).click()
  await page.getByRole('combobox', { name: 'Workspace' }).click()
  await page.getByRole('option', { name: workspaceName }).click()
  await page.getByRole('checkbox', { name: /^Your links/ }).check() // off by default
  await page.locator('.graph-paper').first().click()
  const connected = page.getByRole('region', { name: 'Connected papers' })
  await expect(connected.locator('.graph-connection', { hasText: `agrees · ${TEXT}` })).toBeVisible()
})
