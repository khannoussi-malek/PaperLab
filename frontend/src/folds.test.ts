import { expect, test } from 'vitest'

// Folds (<details>) share one marker: a chevron that turns when open, in place of the browser's own triangle.
// Vitest stubs CSS imports, so the file is read from disk (node:fs by a computed name: tsc keeps vite/client only).
test('every fold hides the browser marker and draws a chevron that turns when open', async () => {
  const fs = await import(/* @vite-ignore */ ['node', 'fs'].join(':'))
  const css: string = fs.readFileSync(new URL('./index.css', import.meta.url), 'utf8')
  expect(css).toMatch(/summary::-webkit-details-marker\s*{\s*display:\s*none/)
  expect(css).toMatch(/summary::before\s*{[^}]*border-right:[^}]*rotate\(-45deg\)/)
  expect(css).toMatch(/details\[open\]\s*>\s*summary::before\s*{[^}]*rotate\(45deg\)/)
})
