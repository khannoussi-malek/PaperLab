// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { ReviewTab } from './ReviewTab'

afterEach(cleanup)

const panels = { search: 'results', tree: 'tree', acquisition: 'pdfs', screening: 'review', reading: 'reading', prisma: 'prisma' }

test('the step bar is a stepper: a number, the name, and the count in words', () => {
  render(<ReviewTab tab="acquisition" onTabChange={() => {}} counts={{ search: 3, acquisition: 12 }} panels={panels} />)
  const pdfs = screen.getByRole('tab', { name: 'Get PDFs, step 2 of 5, 12 to fetch' })
  expect(pdfs.querySelector('[data-step-number]')?.textContent).toBe('2')
  expect(pdfs.textContent).toBe('2Get PDFs12 to fetch')
  expect(screen.getByRole('tab', { name: 'Search & screen, step 1 of 5, 3 to screen' }).textContent).toBe('1Search & screen3 to screen')
  expect(screen.getByRole('tab', { name: 'PRISMA report, step 5 of 5' }).textContent).toBe('5PRISMA report')
})

test('Results and Snowball tree are a small switch under step 1', () => {
  render(<ReviewTab tab="search" onTabChange={() => {}} counts={{}} panels={panels} />)
  expect(screen.getByRole('tablist', { name: 'Step 1 view' }).className).toContain('h-7')
})

test('below lg only the active step shows its name; the others keep it as their name and tooltip', () => {
  render(<ReviewTab tab="acquisition" onTabChange={() => {}} counts={{ search: 3 }} panels={panels} />)
  const search = screen.getByRole('tab', { name: 'Search & screen, step 1 of 5, 3 to screen' })
  expect(search.getAttribute('title')).toBe('Search & screen · 3 to screen')
  // The name and count hide below lg unless the step is the active one.
  const words = search.querySelector('[data-step-words]')!
  expect(words.className).toMatch(/(^| )hidden /)
  expect(words.className).toContain('max-lg:group-data-[state=active]/step:inline-flex')
})
