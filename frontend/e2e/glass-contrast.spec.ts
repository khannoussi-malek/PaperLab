import type { Locator, Page } from '@playwright/test'
import { expect, openReader, test } from './fixtures'

/** The colour most of an element is painted in, read from a screenshot: computed styles can't see what glass lets through. */
async function paintedColour(page: Page, locator: Locator): Promise<[number, number, number]> {
  const png = (await locator.screenshot()).toString('base64')
  return page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const { data: pixels } = context.getImageData(0, 0, bitmap.width, bitmap.height)
    const counts = new Map<string, number>()
    for (let i = 0; i < pixels.length; i += 4) {
      const key = `${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const [top] = [...counts].sort((a, b) => b[1] - a[1])[0]
    return top.split(',').map(Number) as [number, number, number]
  }, png)
}

const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: number[], b: number[]) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

const MUTED_DARK = [148, 163, 184] // --muted-foreground under .dark: the menu's hint lines

test('a menu stays readable in the dark theme over a white page', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('paperlab-theme', 'dark'))
  await page.goto('/')
  // Stands in for the PDF preview, which is white in both themes, so the test doesn't depend on the library's papers.
  await page.evaluate(() => {
    const paper = document.createElement('div')
    paper.style.cssText = 'position:fixed;inset:44px 0 0 0;background:#fff;z-index:10'
    document.body.append(paper)
  })
  await page.getByRole('button', { name: 'Add papers' }).click()
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  await expect.poll(async () => contrast(await paintedColour(page, menu), MUTED_DARK)).toBeGreaterThanOrEqual(4.5)
})

test('an enabled button on a glass panel is white in the light theme, not the grey of a disabled one', async ({ page, paperId }) => {
  await page.addInitScript(() => localStorage.setItem('paperlab-theme', 'light'))
  await openReader(page, paperId)
  const button = page.getByRole('button', { name: 'Suggest notes' })
  await expect(button).toHaveAttribute('data-lg')
  await expect.poll(async () => luminance(await paintedColour(page, button))).toBeGreaterThan(0.85)
})
