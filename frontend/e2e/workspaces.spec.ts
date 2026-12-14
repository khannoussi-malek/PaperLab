import type { Page } from '@playwright/test'
import { deleteFromRow, expect, test } from './fixtures'

const TAKEN = 'A workspace with this name already exists'

const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Workspaces' })

/** The sidebar row holding the workspace link named exactly `name`. */
const workspaceRow = (page: Page, name: string) =>
  sidebar(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name, exact: true }) })

async function openWorkspaceMenu(page: Page, name: string) {
  const row = workspaceRow(page, name)
  await row.hover()
  await row.getByRole('button', { name: 'Workspace actions' }).click()
}

async function workspaceIdsOf(page: Page, paperId: string): Promise<string[]> {
  const papers: { id: string; workspace_ids: string[] }[] = await (await page.request.get('/api/papers')).json()
  return papers.find((paper) => paper.id === paperId)!.workspace_ids
}

test('create a workspace, tick it on a paper, rename it, then delete it and keep the paper', async ({
  page,
  request,
  paperId,
  workspaceName,
}) => {
  await page.goto('/')
  await sidebar(page).getByRole('button', { name: 'New workspace' }).click()
  const name = sidebar(page).getByRole('textbox', { name: 'Workspace name' })
  await name.fill(workspaceName)
  await name.press('Enter')

  await expect(sidebar(page).getByRole('link', { name: workspaceName, exact: true })).toBeVisible()
  const workspaces: { id: string; name: string }[] = await (await request.get('/api/workspaces')).json()
  const workspace = workspaces.find((w) => w.name === workspaceName)!
  await expect(page).toHaveURL(new RegExp(`#/workspaces/${workspace.id}$`))

  // The paper's menu lists the workspace with a check mark that follows its membership.
  await page.goto('/')
  const row = page.locator('.paper-row').filter({ has: page.locator(`a[href="#/papers/${paperId}"]`) })
  await row.getByRole('button', { name: 'Paper actions' }).click()
  await page.getByRole('menuitem', { name: 'Add to workspace…' }).click()
  const tick = page.getByRole('menuitemcheckbox', { name: workspaceName })
  await expect(tick).toHaveAttribute('aria-checked', 'false')
  await tick.click()
  await expect(tick).toHaveAttribute('aria-checked', 'true')
  expect(await workspaceIdsOf(page, paperId)).toEqual([workspace.id])
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0) // fading out, it takes focus back and would close the next menu

  await openWorkspaceMenu(page, workspaceName)
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  await expect(name).toHaveValue(workspaceName)
  await name.fill(`${workspaceName} renamed`)
  await name.press('Enter')
  await expect(sidebar(page).getByRole('link', { name: `${workspaceName} renamed`, exact: true })).toBeVisible()

  const confirmations: string[] = []
  page.once('dialog', (dialog) => {
    confirmations.push(dialog.message())
    void dialog.accept()
  })
  await openWorkspaceMenu(page, `${workspaceName} renamed`)
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(workspaceRow(page, `${workspaceName} renamed`)).toHaveCount(0)
  expect(confirmations).toEqual([`Delete the workspace "${workspaceName} renamed"? Papers and notes stay in your library.`])
  await expect(row).toBeVisible()
  // A poll, not a single read: the delete confirms in the UI slightly before the membership row's own
  // cascade is guaranteed visible to a fresh, unrelated request.
  await expect.poll(() => workspaceIdsOf(page, paperId)).toEqual([])
})

test('keyboard: Escape on a workspace menu returns focus to its trigger, and finishing create moves focus off the body', async ({
  page,
  workspaceName,
}) => {
  await page.goto('/')
  const newWorkspaceButton = sidebar(page).getByRole('button', { name: 'New workspace' })
  await newWorkspaceButton.click()
  const name = sidebar(page).getByRole('textbox', { name: 'Workspace name' })
  // Cancelling with Escape stays on this same page (no navigation), so focus returns to the button directly.
  await name.press('Escape')
  await expect(newWorkspaceButton).toBeFocused()

  await newWorkspaceButton.click()
  await name.fill(workspaceName)
  await name.press('Enter')
  await expect(sidebar(page).getByRole('link', { name: workspaceName, exact: true })).toBeVisible()

  await page.goto('/')
  const trigger = workspaceRow(page, workspaceName).getByRole('button', { name: 'Workspace actions' })
  await trigger.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()

  await newWorkspaceButton.focus()
  await page.keyboard.press('Enter')
  await name.fill(`${workspaceName} 2`)
  await name.press('Enter')
  // Finishing create navigates to the new workspace's own page (a fresh sidebar, so the button above is gone):
  // its heading takes focus instead of leaving it stranded on the body.
  const heading = page.getByRole('heading', { level: 1 })
  await expect(heading).toHaveText(`${workspaceName} 2`)
  await expect(heading).toBeFocused()
})

test('deleting a paper refreshes its workspaces without a reload', async ({ page, request, paperId, workspaceName }) => {
  const created = await request.post('/api/workspaces', { data: { name: workspaceName } })
  expect(created.status()).toBe(201)
  const workspace = await created.json()
  expect((await request.put(`/api/workspaces/${workspace.id}/papers/${paperId}`)).status()).toBe(204)

  await page.goto('/')
  // Wait for the page's own initial fetches (every paper row's menu also queries workspaces) to fully
  // settle, so the wait below can only catch a later refetch, not a straggling one from first mount.
  await expect(sidebar(page).getByRole('link', { name: workspaceName, exact: true })).toBeVisible()
  await page.waitForLoadState('networkidle')
  const row = page.locator('.paper-row').filter({ has: page.locator(`a[href="#/papers/${paperId}"]`) })
  page.once('dialog', (dialog) => void dialog.accept())
  // The delete mutation invalidating `keys.workspaces` is what makes the app refetch this on its own.
  const refetch = page.waitForResponse(
    (response) => response.request().method() === 'GET' && response.url().endsWith('/api/workspaces'),
  )
  await deleteFromRow(row)
  await refetch
})

test('a duplicate or blank name is refused with a message, when creating and when renaming', async ({
  page,
  request,
  workspaceName,
}) => {
  for (const suffix of ['A', 'B']) {
    expect((await request.post('/api/workspaces', { data: { name: `${workspaceName} ${suffix}` } })).status()).toBe(201)
  }
  await page.goto('/')
  const name = sidebar(page).getByRole('textbox', { name: 'Workspace name' })

  await sidebar(page).getByRole('button', { name: 'New workspace' }).click()
  await name.fill(`${workspaceName} A`)
  await name.press('Enter')
  await expect(sidebar(page).getByRole('alert')).toHaveText(TAKEN)
  await name.press('Escape')
  await expect(name).toHaveCount(0)

  await openWorkspaceMenu(page, `${workspaceName} B`)
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  await name.fill(`${workspaceName} A`)
  await name.press('Enter')
  await expect(sidebar(page).getByRole('alert')).toHaveText(TAKEN)
  await name.fill('   ')
  await name.press('Enter')
  await expect(sidebar(page).getByRole('alert')).toHaveText('Enter a name')

  const names = (await (await request.get('/api/workspaces')).json()).map((w: { name: string }) => w.name)
  expect(names.filter((n: string) => n.startsWith(workspaceName)).sort()).toEqual([`${workspaceName} A`, `${workspaceName} B`])
})

test('the paper menu opens its workspace list beside the menu, fully on screen', async ({
  page,
  paperId,
  workspaceName,
  workspaceId,
}) => {
  expect(workspaceId).toBeTruthy()
  await page.goto('/')
  const row = page.locator('.paper-row').filter({ has: page.locator(`a[href="#/papers/${paperId}"]`) })
  await row.getByRole('button', { name: 'Paper actions' }).click()
  await page.getByRole('menuitem', { name: 'Add to workspace…' }).hover()
  const tick = page.getByRole('menuitemcheckbox', { name: workspaceName })
  await expect(tick).toBeVisible()

  // Not rendered inside the parent menu, whose scroll box and glass filter would clip it.
  expect(await tick.evaluate((el) => el.closest('[data-slot="dropdown-menu-content"]') === null)).toBe(true)
  // Really painted where it is: the element at its centre is the item itself.
  await expect
    .poll(() =>
      tick.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        return hit !== null && el.contains(hit)
      }),
    )
    .toBe(true)
})

test('right-clicking a paper row opens its menu where the pointer is', async ({
  page,
  paperId,
  workspaceName,
  workspaceId,
}) => {
  expect(workspaceId).toBeTruthy()
  await page.goto('/')
  const row = page.locator('.paper-row').filter({ has: page.locator(`a[href="#/papers/${paperId}"]`) })
  const rowBox = (await row.boundingBox())!
  const click = { x: rowBox.width / 3, y: rowBox.height / 2 }
  await row.click({ button: 'right', position: click })

  const add = page.getByRole('menuitem', { name: 'Add to workspace…' })
  const menuBox = (await page.getByRole('menu').filter({ has: add }).boundingBox())!
  expect(Math.abs(menuBox.x - (rowBox.x + click.x))).toBeLessThan(8)
  expect(Math.abs(menuBox.y - (rowBox.y + click.y))).toBeLessThan(8)

  await add.hover()
  await expect(page.getByRole('menuitemcheckbox', { name: workspaceName })).toBeVisible()
  // The right-click didn't also follow the row's link to the reader.
  await expect(page).not.toHaveURL(/#\/papers\//)
})

test('a long list shows the recent workspaces; one picked from the full list becomes recent and stays so after a reload', async ({
  page,
  request,
  workspaceName,
}) => {
  for (let i = 1; i <= 8; i++) {
    expect((await request.post('/api/workspaces', { data: { name: `${workspaceName} ${i}` } })).status()).toBe(201)
  }
  const oldest = sidebar(page).getByRole('link', { name: `${workspaceName} 1`, exact: true })
  await page.goto('/')
  await expect(sidebar(page).getByRole('link')).toHaveCount(6)
  await expect(oldest).toHaveCount(0)

  await sidebar(page).getByRole('button', { name: /^All \d+ workspaces$/ }).click()
  await expect(sidebar(page).getByRole('button', { name: 'Import package…' })).toBeVisible()
  await oldest.click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${workspaceName} 1`)
  await expect(sidebar(page).getByRole('link')).toHaveCount(6)
  await expect(oldest).toHaveAttribute('aria-current', 'page')

  await page.goto('/')
  await page.reload()
  await expect(sidebar(page).getByRole('link')).toHaveCount(6)
  await expect(oldest).toBeVisible()

  // The phone's drawer shows the same short list. Once the page is in: until then its stand-in shell holds the button.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('searchbox', { name: 'Search papers' })).toBeVisible()
  await page.getByRole('button', { name: 'Open navigation' }).click()
  const drawer = page.getByRole('dialog', { name: 'Navigation' }).getByRole('navigation', { name: 'Workspaces' })
  await expect(drawer.getByRole('button', { name: /^All \d+ workspaces$/ })).toBeVisible()
  await expect(drawer.getByRole('link')).toHaveCount(6)
  await expect(drawer.getByRole('link', { name: `${workspaceName} 1`, exact: true })).toBeVisible()
})
