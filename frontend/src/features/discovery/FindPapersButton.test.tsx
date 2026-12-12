// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { FindPapersButton } from './FindPapersButton'

vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>)

test('the plain "Find papers" button (library page) opens its dialog', () => {
  wrap(<FindPapersButton />)
  fireEvent.click(screen.getByRole('button', { name: 'Find papers' }))
  expect(screen.getByRole('dialog', { name: 'Find papers' })).toBeTruthy()
})

test('with a label and a tooltip it still opens its dialog', () => {
  wrap(<FindPapersButton label="Find by DOI or title" hint="Look it up." />)
  fireEvent.click(screen.getByRole('button', { name: 'Find by DOI or title' }))
  expect(screen.getByRole('dialog', { name: 'Find papers' })).toBeTruthy()
})

test('the description no longer says free PDF only', () => {
  wrap(<FindPapersButton />)
  fireEvent.click(screen.getByRole('button', { name: 'Find papers' }))
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Add downloads a free PDF when there is one (arXiv, a repository or an open-access publisher). Without one, you can save the paper without a PDF.',
  )
})
