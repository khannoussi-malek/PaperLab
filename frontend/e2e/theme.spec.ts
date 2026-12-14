import { expect, openReader, test } from './fixtures'

test('the theme toggle switches to dark, survives a reload, and "System" follows the OS', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const html = page.locator('html')
  await expect(html).not.toHaveClass(/\bdark\b/)

  await page.getByRole('button', { name: 'Toggle theme' }).click()
  await page.getByRole('menuitem', { name: 'Dark' }).click()
  await expect(html).toHaveClass(/\bdark\b/)
  await page.reload()
  await expect(html).toHaveClass(/\bdark\b/)

  await page.getByRole('button', { name: 'Toggle theme' }).click()
  await page.getByRole('menuitem', { name: 'System' }).click()
  await expect(html).not.toHaveClass(/\bdark\b/)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(html).toHaveClass(/\bdark\b/)
})

test('form controls follow the app theme, not the Mac: light boxes in Light on a dark system, and the reverse', async ({ page, paperId }) => {
  const scheme = () => page.locator('html').evaluate((element) => getComputedStyle(element).colorScheme)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript(() => localStorage.setItem('paperlab-theme', 'light'))
  await openReader(page, paperId) // PDF.js's stylesheet, loaded with the reader, sets a scheme of its own
  await expect(page.locator('.textLayer').first()).toBeVisible()
  expect(await scheme()).toBe('light')
  await page.emulateMedia({ colorScheme: 'light' })
  await page.getByRole('button', { name: 'Toggle theme' }).click()
  await page.getByRole('menuitem', { name: 'Dark' }).click()
  await expect.poll(scheme).toBe('dark')
})
