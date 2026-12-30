// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { KnownPapers } from '@/entities'
import { KnownPapersCheck } from '@/features/search/KnownPapersCheck'
import { api } from '@/services/api'

afterEach(() => vi.restoreAllMocks())

function show(answer: Promise<KnownPapers>) {
  const asked = vi.spyOn(api, 'knownPapers').mockReturnValue(answer)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(<QueryClientProvider client={client}><KnownPapersCheck workspaceId="w1" /></QueryClientProvider>)
  return { asked, ...view }
}

test('says how many of your own papers the results include and lists the missed ones on request', async () => {
  show(Promise.resolve({ total: 6, found: 5, missed: [{ id: 'p1', title: 'A missed paper' }] }))
  expect(await screen.findByText(/include 5 of the 6 papers you added yourself/)).toBeInTheDocument()
  expect(screen.queryByText('A missed paper')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show the 1 missing paper' }))
  expect(screen.getByRole('link', { name: 'A missed paper' })).toHaveAttribute('href', '#/papers/p1')
  expect(screen.getByText(/words from their titles/)).toBeInTheDocument()
})

test('all found has nothing to show', async () => {
  show(Promise.resolve({ total: 6, found: 6, missed: [] }))
  expect(await screen.findByText(/include all 6 papers/)).toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
})

test('too few papers to judge by say nothing', async () => {
  const { asked, container } = show(Promise.resolve({ total: 4, found: 0, missed: [] }))
  await waitFor(() => expect(asked).toHaveBeenCalledWith('w1'))
  expect(container).toBeEmptyDOMElement()
})

test('a failed check says so', async () => {
  show(Promise.reject(new Error('down')))
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't check")
})
