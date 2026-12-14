import { expect, openReader, pickLens, pickTool, test } from './fixtures'

for (const [width, height] of [[1024, 768], [390, 844]]) {
  test(`at ${width} px the title has room and nothing scrolls sideways, also with a lens and a drawing mode on`, async ({ page, paperId }) => {
    await page.setViewportSize({ width, height })
    await openReader(page, paperId)
    const fits = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      expect((await page.getByRole('heading', { level: 1 }).boundingBox())!.width).toBeGreaterThan(100)
      await expect(page.getByRole('button', { name: 'Tools' })).toBeInViewport({ ratio: 1 })
    }
    await fits()
    await pickLens(page, 'Key ideas')
    await expect(page.getByRole('combobox', { name: 'Show sections' })).toBeInViewport({ ratio: 1 })
    await fits()
    await pickTool(page, 'Capture table')
    await expect(page.getByRole('button', { name: 'Capture table' })).toBeInViewport({ ratio: 1 })
    await fits()
  })
}

test('what is switched on is switched off from the bar, and the keyboard goes back to Tools', async ({ page, paperId }) => {
  await openReader(page, paperId)
  const tools = page.getByRole('button', { name: 'Tools' })

  await pickLens(page, 'Key ideas')
  await page.getByRole('combobox', { name: 'Show sections' }).click()
  await page.getByRole('option', { name: 'Full paper' }).click()
  await expect(page.getByRole('combobox', { name: 'Show sections' })).toHaveCount(0)
  await expect(tools).toBeFocused()

  await pickTool(page, 'Note on figure')
  // Esc closes the menu that is open, and only then the mode.
  await tools.click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.getByRole('button', { name: 'Note on figure', pressed: true }).click()
  await expect(page.getByRole('button', { name: 'Note on figure' })).toHaveCount(0)
  await expect(tools).toBeFocused()

  await pickTool(page, 'Edit details…')
  await expect(page.getByRole('dialog', { name: 'Edit details' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Edit details' })).toHaveCount(0)
  await expect(tools).toBeFocused()
})

test('a phone shows what is unusual about the paper too, on a line of its own', async ({ page, request, paperId }) => {
  expect((await request.patch(`/api/papers/${paperId}`, { data: { source_type: 'preprint', peer_reviewed: 'false' } })).ok()).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await openReader(page, paperId)
  const label = page.locator('header').getByText('Preprint', { exact: true })
  await expect(label).toBeInViewport({ ratio: 1 })
  const [labelBox, toolsBox] = [await label.boundingBox(), await page.getByRole('button', { name: 'Tools' }).boundingBox()]
  expect(labelBox!.y).toBeGreaterThan(toolsBox!.y + toolsBox!.height - 1)
})

test("the paper's tags are in the Tools menu, each leading to its workspace's papers", async ({ page, request, paperId, workspaceId, workspaceName }) => {
  expect((await request.put(`/api/workspaces/${workspaceId}/papers/${paperId}`)).ok()).toBe(true)
  const tag = await request.post(`/api/workspaces/${workspaceId}/tags/apply`, { data: { tag: 'rct', paper_ids: [paperId] } })
  expect(tag.ok(), await tag.text()).toBe(true)
  await openReader(page, paperId)
  await page.getByRole('button', { name: 'Tools' }).click()
  await page.getByRole('menuitem', { name: 'Tags (1)' }).click()
  await page.getByRole('menuitem', { name: `Show papers tagged rct in ${workspaceName}` }).click()
  await expect(page).toHaveURL(new RegExp(`#/workspaces/${workspaceId}\\?tags=rct$`))
})
