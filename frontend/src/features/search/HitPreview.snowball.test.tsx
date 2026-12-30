// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Hit } from '@/entities'
import { api } from '@/services/api'
import { HitPreview } from '@/features/search/HitPreview'

const hit = { id: 'h1', title: 'Paper', normalized_title: 'paper', sources: [], acquisition_status: 'imported' } as unknown as Hit
afterEach(() => { cleanup(); vi.restoreAllMocks() })

function mount(h: Hit = hit) {
  vi.spyOn(api, 'hitPaths').mockResolvedValue([])
  vi.spyOn(api, 'provenance').mockResolvedValue({ roots: [], nodes: [], links: [], levels: [], truncated: false } as never)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const ui = (x: Hit) => (
    <QueryClientProvider client={client}>
      <HitPreview hit={x} workspaceId="w1" onReview={() => {}} onAddPdf={() => {}} addPdfPending={false} onUpload={() => {}} uploadPending={false} />
    </QueryClientProvider>
  )
  const view = render(ui(h))
  return (x: Hit) => view.rerender(ui(x))
}

test('Find citing & cited papers snowballs only this hit, both ways, and says what it found', async () => {
  const snowball = vi.spyOn(api, 'snowball').mockResolvedValue({ new_hits: 3, skipped_seeds: [], errors: {} } as never)
  mount()
  fireEvent.click(screen.getByRole('button', { name: 'Find citing & cited papers' }))
  await waitFor(() => expect(snowball).toHaveBeenCalledWith('w1', { seed_hit_ids: ['h1'], seed_paper_ids: [], backward: true, forward: true }))
  expect(await screen.findByText('Found 3 new papers.')).toBeTruthy()
})

test('a failed snowball shows a friendly error', async () => {
  vi.spyOn(api, 'snowball').mockRejectedValue(new Error('HTTP 429 from api.semanticscholar.org'))
  mount()
  fireEvent.click(screen.getByRole('button', { name: 'Find citing & cited papers' }))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Semantic Scholar refused'))
})

test('Navigate from here opens the Snowball tree on this hit', () => {
  history.replaceState(null, '', '#/workspaces/w1?tab=search')
  mount()
  expect(screen.getByRole('link', { name: 'Navigate from here' }).getAttribute('href')).toBe('#/workspaces/w1?tab=tree&navPaper=h1')
})

test('selecting another hit does not carry the first hit\'s snowball result over', async () => {
  vi.spyOn(api, 'snowball').mockResolvedValue({ new_hits: 3, skipped_seeds: [], errors: {} } as never)
  const show = mount()
  fireEvent.click(screen.getByRole('button', { name: 'Find citing & cited papers' }))
  expect(await screen.findByText('Found 3 new papers.')).toBeTruthy()
  show({ ...hit, id: 'h2', title: 'Other' } as Hit)
  expect(screen.queryByText('Found 3 new papers.')).toBeNull()
})

test('screening buttons are neutral until chosen, then the current one is pressed', () => {
  const rerender = mount()
  for (const name of ['Relevant', 'Maybe', 'Not relevant']) expect(screen.getByRole('button', { name }).getAttribute('aria-pressed')).toBe('false')
  rerender({ ...hit, stage1_status: 'relevant' } as Hit)
  expect(screen.getByRole('button', { name: 'Relevant' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('button', { name: 'Maybe' }).getAttribute('aria-pressed')).toBe('false')
})

test('deciding comes first: Relevant sits above Find citing & cited papers', () => {
  mount()
  const relevant = screen.getByRole('button', { name: 'Relevant' })
  const snowball = screen.getByRole('button', { name: 'Find citing & cited papers' })
  expect(relevant.compareDocumentPosition(snowball) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('what you read to decide comes before where it came from', () => {
  mount({ ...hit, abstract: 'We ran a trial.', sources: ['arxiv'] } as unknown as Hit)
  const follows = (first: Element, second: Element) =>
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  follows(screen.getByRole('button', { name: 'Not relevant' }), screen.getByText('We ran a trial.'))
  follows(screen.getByText('We ran a trial.'), screen.getByText('Found via arXiv'))
  follows(screen.getByText('We ran a trial.'), screen.getByRole('button', { name: 'Find citing & cited papers' }))
})

test('a rating that failed says so once, with nothing to accept', () => {
  mount({ ...hit, suggestion: 'unsure', suggestion_note: 'model error', suggestion_flags: ['model_error'] } as unknown as Hit)
  expect(screen.getByText("The AI couldn't rate this one.")).toBeInTheDocument()
  expect(screen.queryByText(/model error/)).toBeNull()
  expect(screen.queryByText('Unsure')).toBeNull()
})

test('code or data links in the abstract stand above it, and a result without one says nothing', () => {
  const rerender = mount({ ...hit, abstract: 'Our tool is at https://github.com/a/tool.' } as Hit)
  const link = screen.getByRole('link', { name: 'github.com/a/tool' })
  expect(link.getAttribute('href')).toBe('https://github.com/a/tool')
  expect(link.getAttribute('rel')).toBe('noreferrer')
  expect(link.closest('p')?.textContent).toBe('Code or datagithub.com/a/tool')
  rerender({ ...hit, abstract: 'No links here.' } as Hit)
  expect(screen.queryByText('Code or data')).toBeNull()
})
