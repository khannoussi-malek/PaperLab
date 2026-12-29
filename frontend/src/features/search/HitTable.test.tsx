// @vitest-environment jsdom
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { HitTable } from '@/features/search/HitTable'
import type { Hit, SearchRun } from '@/entities'
import { api } from '@/services/api'
import { GLOSSARY } from '@/components/glossary'
import { sileo } from 'sileo'

/** The row list only — excludes the preview panel, which also renders the current hit's title/byline. Always
 * present (even before data loads), so this can be synchronous. */
const pool = () => within(screen.getByLabelText('Result list'))
/** The preview panel only. Only mounts once there's a hit to preview, so this is async. */
const preview = async () => within(await screen.findByLabelText('Result preview'))

function renderWithClient(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return { client, ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>) }
}

const baseHit = {
  id: 'h1',
  run_id: 'run-1',
  external_ref_id: null,
  source_method: 'arxiv',
  normalized_title: 'a paper about llms',
  first_seen_at: '2026-09-24T00:00:00Z',
  stage1_status: null,
  stage1_exclude_reason: null,
  stage1_note: null,
  priority: null,
  topic_fit: null,
  acquisition_status: 'pending',
  paper_id: null,
  sources: [],
  peer_review: 'unknown',
} satisfies Hit

beforeEach(() => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [baseHit], next_cursor: null })
  vi.spyOn(api, 'patchSearchHit').mockResolvedValue(baseHit)
  vi.spyOn(api, 'importSearchHits')
  vi.spyOn(api, 'uploadHitPdf')
  vi.spyOn(api, 'clearSearchHits')
  vi.spyOn(api, 'bulkPatchSearchHits').mockResolvedValue({ updated: 1 })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  // jsdom never lays anything out, so offsetHeight is always 0 — the virtualizer treats a zero-height
  // scroll container as "nothing visible" and renders no rows at all. Give it a plausible viewport.
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(600)
})

afterEach(() => {
  vi.restoreAllMocks()
  // The sort choice persists to localStorage (hitSort.ts) keyed by workspace id; every test here uses 'ws-1', so
  // without this a sort change in one test (e.g. the ranked-order test below) leaks into the next one.
  localStorage.clear()
})

test('renders hit titles from the paginated query', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  expect(await pool().findByText('a paper about llms')).toBeInTheDocument()
})

test('a hit with a linked ExternalRef shows its real title and a compact byline in the row, not just normalized_title', async () => {
  const richHit: Hit = {
    ...baseHit,
    title: 'Attention Is All You Need',
    authors: ['Ashish Vaswani', 'Noam Shazeer', 'Niki Parmar', 'Jakob Uszkoreit'],
    year: 2017,
  }
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [richHit], next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText(/Attention Is All You Need/)

  // Byline caps at 3 authors even though 4 are present.
  expect(pool().getByText(/Ashish Vaswani, Noam Shazeer, Niki Parmar · 2017/)).toBeInTheDocument()
  expect(pool().queryByText(/Jakob Uszkoreit/)).not.toBeInTheDocument()
  expect(pool().queryByText('a paper about llms')).not.toBeInTheDocument()
})

test('a row is a title, a byline and one status: no source name, no score chip, no Accept button', async () => {
  const hit = { ...baseHit, title: 'Sleep trial', sources: ['arxiv'], suggestion: 'include', suggestion_relevance: 5, suggestion_confidence: 'low' } as Hit
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [hit], next_cursor: null })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Sleep trial')

  expect(pool().getByText('AI: include 5/5 · check')).toBeInTheDocument()
  expect(pool().queryByText('arXiv')).toBeNull()
  expect(pool().queryByText('Unreviewed')).toBeNull()
  expect(pool().getAllByRole('button')).toEqual([pool().getByRole('button', { name: 'Result actions' })])
  expect((await preview()).getByRole('button', { name: 'low confidence' })).toBeInTheDocument()
})

test('the preview panel lists every source that matched the hit, not just the first', async () => {
  const hit: Hit = { ...baseHit, sources: ['arxiv', 'openalex', 'core'] }
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [hit], next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()

  expect(await panel.findByText('Found via arXiv, OpenAlex, CORE')).toBeInTheDocument()
})

test('a hit with an abstract or an already-acquired PDF sorts before one with neither', async () => {
  localStorage.setItem('paperlab-hit-sort:ws-1', 'found') // abstracts first is found order's own touch
  const hits: Hit[] = [
    { ...baseHit, id: 'h1', title: 'No Info Paper', normalized_title: 'no info paper' },
    { ...baseHit, id: 'h2', title: 'Has Abstract Paper', normalized_title: 'has abstract paper', abstract: 'A summary.' },
    { ...baseHit, id: 'h3', title: 'Has PDF Paper', normalized_title: 'has pdf paper', acquisition_status: 'imported' },
  ]
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: hits, next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('No Info Paper')

  const text = screen.getByLabelText('Result list').textContent ?? ''
  expect(text.indexOf('Has Abstract Paper')).toBeLessThan(text.indexOf('No Info Paper'))
  expect(text.indexOf('Has PDF Paper')).toBeLessThan(text.indexOf('No Info Paper'))
})

test('the sort is stable: hits within the same group (both informative, or both bare) keep their server order', async () => {
  localStorage.setItem('paperlab-hit-sort:ws-1', 'found') // abstracts first is found order's own touch
  const hits: Hit[] = [
    { ...baseHit, id: 'h1', title: 'Bare First', normalized_title: 'bare first' },
    { ...baseHit, id: 'h2', title: 'Abstract First', normalized_title: 'abstract first', abstract: 'One.' },
    { ...baseHit, id: 'h3', title: 'Abstract Second', normalized_title: 'abstract second', abstract: 'Two.' },
    { ...baseHit, id: 'h4', title: 'Bare Second', normalized_title: 'bare second' },
  ]
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: hits, next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Bare First')

  const text = screen.getByLabelText('Result list').textContent ?? ''
  expect(text.indexOf('Abstract First')).toBeLessThan(text.indexOf('Abstract Second'))
  expect(text.indexOf('Bare First')).toBeLessThan(text.indexOf('Bare Second'))
})

test('typing in the search box filters the pool by title, client-side, with no new request', async () => {
  const hits: Hit[] = [
    { ...baseHit, id: 'h1', title: 'Attention Is All You Need', normalized_title: 'attention is all you need' },
    { ...baseHit, id: 'h2', title: 'BERT: Pre-training', normalized_title: 'bert pre-training' },
  ]
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: hits, next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Attention Is All You Need')
  const callsBeforeTyping = vi.mocked(api.listSearchHits).mock.calls.length

  fireEvent.change(screen.getByLabelText('Search results'), { target: { value: 'bert' } })

  await waitFor(() => expect(pool().queryByText('Attention Is All You Need')).not.toBeInTheDocument())
  expect(pool().getByText('BERT: Pre-training')).toBeInTheDocument()
  expect(screen.getByText('1 of 2 results')).toBeInTheDocument()
  expect(api.listSearchHits).toHaveBeenCalledTimes(callsBeforeTyping)
})

test('the search box also matches the abstract, not just the title', async () => {
  const hits: Hit[] = [
    {
      ...baseHit, id: 'h1', title: 'Attention Is All You Need', normalized_title: 'attention is all you need',
      abstract: 'A novel network architecture based solely on attention mechanisms.',
    },
    {
      ...baseHit, id: 'h2', title: 'BERT: Pre-training', normalized_title: 'bert pre-training',
      abstract: 'We introduce a new language representation model.',
    },
  ]
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: hits, next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Attention Is All You Need')

  // "mechanisms" appears only in the first hit's abstract, not in either title.
  fireEvent.change(screen.getByLabelText('Search results'), { target: { value: 'mechanisms' } })

  await waitFor(() => expect(pool().queryByText('BERT: Pre-training')).not.toBeInTheDocument())
  expect(pool().getByText('Attention Is All You Need')).toBeInTheDocument()
})

test('a filter that matches nothing says so instead of showing an empty list', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')

  fireEvent.change(screen.getByLabelText('Search results'), { target: { value: 'nonexistent' } })

  expect(await screen.findByRole('heading', { name: 'No results match these filters.' })).toBeInTheDocument()
})

test('Clear filters resets the text filter and brings the rows back', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  fireEvent.change(screen.getByLabelText('Search results'), { target: { value: 'nonexistent' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }))
  expect(screen.getByLabelText('Search results')).toHaveValue('')
  expect(await pool().findByText('a paper about llms')).toBeInTheDocument()
})

test('while loading it shows a skeleton, not the empty copy', () => {
  vi.spyOn(api, 'listSearchHits').mockReturnValue(new Promise(() => {}))
  renderWithClient(<HitTable workspaceId="ws-1" />)
  expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
  expect(screen.queryByText('No results yet: run a search above.')).not.toBeInTheDocument()
})

test('with no hits it says to run a search', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [], next_cursor: null })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  expect(await screen.findByRole('heading', { name: 'No results yet: run a search above.' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
})

test('the previewed hit shows its title, byline and abstract in the side panel', async () => {
  const richHit: Hit = {
    ...baseHit,
    title: 'Attention Is All You Need',
    authors: ['Ashish Vaswani'],
    year: 2017,
    venue: 'NeurIPS',
    abstract: 'The dominant sequence transduction models are based on complex recurrent networks.',
  }
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [richHit], next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  // A single hit is previewed by default (falls back to the first loaded row).
  const panel = await preview()
  await panel.findByText('Attention Is All You Need')

  expect(panel.getByText('Ashish Vaswani · 2017 · NeurIPS')).toBeInTheDocument()
  expect(
    panel.getByText('The dominant sequence transduction models are based on complex recurrent networks.'),
  ).toBeInTheDocument()
})

test('clicking a row previews it, and hovering another row does nothing', async () => {
  const hits: Hit[] = [
    { ...baseHit, id: 'h1', title: 'First Paper', normalized_title: 'first paper' },
    { ...baseHit, id: 'h2', title: 'Second Paper', normalized_title: 'second paper' },
  ]
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: hits, next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('First Paper') // the first row previews by default

  fireEvent.mouseEnter(pool().getByText('Second Paper'))
  expect(panel.queryByText('Second Paper')).not.toBeInTheDocument() // hover alone changes nothing

  fireEvent.click(pool().getByText('Second Paper'))
  await panel.findByText('Second Paper')
  expect(panel.queryByText('First Paper')).not.toBeInTheDocument()
})

test('↓/↑ move the previewed selection to the next/previous row and stop at the ends', async () => {
  const hits: Hit[] = [
    { ...baseHit, id: 'h1', title: 'First Paper', normalized_title: 'first paper' },
    { ...baseHit, id: 'h2', title: 'Second Paper', normalized_title: 'second paper' },
  ]
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: hits, next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('First Paper')

  const hitPool = screen.getByLabelText('Result list')
  fireEvent.keyDown(hitPool, { key: 'ArrowDown' })
  await panel.findByText('Second Paper')

  fireEvent.keyDown(hitPool, { key: 'ArrowDown' }) // already at the last row — stays put, no wrap
  await panel.findByText('Second Paper')

  fireEvent.keyDown(hitPool, { key: 'ArrowUp' })
  await panel.findByText('First Paper')
})

test('a hit with no linked ExternalRef previews its normalized title and says no abstract is available', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)

  const panel = await preview()
  expect(await panel.findByText('a paper about llms')).toBeInTheDocument()
  expect(panel.getByText('No abstract available for this result.')).toBeInTheDocument()
})

test('focusing a different row (via its ⋮ button) swaps the preview immediately, no hover delay', async () => {
  const hits: Hit[] = [
    { ...baseHit, id: 'h1', title: 'First Paper', normalized_title: 'first paper' },
    { ...baseHit, id: 'h2', title: 'Second Paper', normalized_title: 'second paper' },
  ]
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: hits, next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('First Paper') // the first row previews by default

  const [, secondRowMenuButton] = pool().getAllByRole('button', { name: 'Result actions' })
  fireEvent.focus(secondRowMenuButton)

  await panel.findByText('Second Paper')
  expect(panel.queryByText('First Paper')).not.toBeInTheDocument()
})

test('the preview panel offers the same review actions as the menu, so reading and deciding are the same step', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('a paper about llms')

  fireEvent.click(panel.getByRole('button', { name: 'Relevant' }))

  await waitFor(() => expect(api.patchSearchHit).toHaveBeenCalledWith('ws-1', 'h1', { stage1_status: 'relevant' }))
})

test('the preview panel requires a reason before Not relevant can be clicked, same rule as the menu', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('a paper about llms')

  expect(panel.getByRole('button', { name: 'Not relevant' })).toBeDisabled()

  fireEvent.change(panel.getByLabelText('Exclusion reason'), { target: { value: 'duplicate' } })
  expect(panel.getByRole('button', { name: 'Not relevant' })).toBeEnabled()
  fireEvent.click(panel.getByRole('button', { name: 'Not relevant' }))

  await waitFor(() =>
    expect(api.patchSearchHit).toHaveBeenCalledWith('ws-1', 'h1', {
      stage1_status: 'not_relevant',
      stage1_exclude_reason: 'duplicate',
    }),
  )
})

test('the preview panel offers a way to get the PDF for a hit that needs one: search, open page, copy DOI, upload', async () => {
  const hit: Hit = { ...baseHit, doi: '10.1234/attention', acquisition_status: 'failed' }
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [hit], next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('a paper about llms')

  expect(panel.getByRole('button', { name: 'Add PDF' })).toBeInTheDocument()
  expect(panel.getByRole('link', { name: 'Search by title' })).toHaveAttribute(
    'href',
    'https://scholar.google.com/scholar?q=a%20paper%20about%20llms',
  )
  expect(panel.getByRole('link', { name: 'Open page' })).toHaveAttribute('href', 'https://doi.org/10.1234/attention')
  expect(panel.getByRole('button', { name: 'Copy DOI' })).toBeInTheDocument()
  expect(panel.getByLabelText('Upload PDF for a paper about llms')).toBeInTheDocument()
})

test('Copy DOI in the preview confirms with a passing notice, since the button itself never changes', async () => {
  const hit: Hit = { ...baseHit, doi: '10.1234/attention', acquisition_status: 'failed' }
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [hit], next_cursor: null })
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
  const notice = vi.spyOn(sileo, 'success').mockReturnValue('t1')

  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  fireEvent.click(await panel.findByRole('button', { name: 'Copy DOI' }))

  await waitFor(() => expect(notice).toHaveBeenCalledWith({ title: 'DOI copied', description: '10.1234/attention' }))
})

test('clicking "Add PDF" in the preview panel imports only that one hit, not the whole filter, and never re-fetches the pool', async () => {
  const hit: Hit = { ...baseHit, acquisition_status: 'pending' }
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [hit], next_cursor: null })
  vi.spyOn(api, 'importSearchHits').mockResolvedValue({ imported: 1, failed: 0 })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('a paper about llms')
  const callsBeforeClick = vi.mocked(api.listSearchHits).mock.calls.length

  fireEvent.click(panel.getByRole('button', { name: 'Add PDF' }))

  await waitFor(() => expect(api.importSearchHits).toHaveBeenCalledWith('ws-1', ['h1']))
  // A successful import updates the hit's own acquisition_status (the "Get the PDF" section disappears)
  // by patching the already-loaded row in place, not by re-fetching the pool from the server.
  await waitFor(() => expect(panel.queryByRole('button', { name: 'Add PDF' })).not.toBeInTheDocument())
  expect(api.listSearchHits).toHaveBeenCalledTimes(callsBeforeClick)
})

test('a hit with no free PDF found stays acquirable and tells the user to use the manual options', async () => {
  const hit: Hit = { ...baseHit, acquisition_status: 'pending' }
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [hit], next_cursor: null })
  vi.spyOn(api, 'importSearchHits').mockResolvedValue({ imported: 0, failed: 1 })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('a paper about llms')

  fireEvent.click(panel.getByRole('button', { name: 'Add PDF' }))

  expect(await screen.findByRole('status')).toHaveTextContent('No PDF found automatically')
  // Not a mutation error — the manual fallback options stay offered, same as any other unacquired hit.
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(panel.getByRole('link', { name: 'Search by title' })).toBeInTheDocument()
})

test('uploading a PDF from the preview panel calls the upload mutation for that hit', async () => {
  vi.spyOn(api, 'uploadHitPdf').mockResolvedValue({ ...baseHit, acquisition_status: 'manual', paper_id: 'p1' })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('a paper about llms')

  const file = new File(['%PDF-1.4'], 'paper.pdf', { type: 'application/pdf' })
  fireEvent.change(panel.getByLabelText('Upload PDF for a paper about llms'), { target: { files: [file] } })

  await waitFor(() => expect(api.uploadHitPdf).toHaveBeenCalledWith('ws-1', 'h1', file))
})

test('an already_has_pdf refusal on upload from the preview panel is said in words', async () => {
  vi.spyOn(api, 'uploadHitPdf').mockRejectedValue(new Error('already_has_pdf'))
  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('a paper about llms')

  const file = new File(['%PDF-1.4'], 'paper.pdf', { type: 'application/pdf' })
  fireEvent.change(panel.getByLabelText('Upload PDF for a paper about llms'), { target: { files: [file] } })

  expect(await screen.findByText('This paper already has its PDF.')).toBeInTheDocument()
})

test('the preview panel hides the PDF-getting options once a hit is already imported or manually acquired', async () => {
  const hit: Hit = { ...baseHit, acquisition_status: 'imported' }
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [hit], next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('a paper about llms')

  expect(panel.queryByRole('link', { name: 'Search by title' })).not.toBeInTheDocument()
  expect(panel.queryByLabelText('Upload PDF for a paper about llms')).not.toBeInTheDocument()
})

test('the trailing ⋮ button opens a menu with Relevant, Maybe and Not relevant…', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  fireEvent.pointerDown(pool().getByRole('button', { name: 'Result actions' }))

  expect(await screen.findByRole('menuitem', { name: 'Relevant' })).toBeInTheDocument()
  expect(screen.getByRole('menuitem', { name: 'Maybe' })).toBeInTheDocument()
  expect(screen.getByRole('menuitem', { name: 'Not relevant…' })).toBeInTheDocument()
})

test('right-clicking a row opens the same menu', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  fireEvent.contextMenu(await pool().findByText('a paper about llms'))

  expect(await screen.findByRole('menuitem', { name: 'Relevant' })).toBeInTheDocument()
})

test('marking relevant from the ⋮ menu sends only stage1_status', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  fireEvent.pointerDown(pool().getByRole('button', { name: 'Result actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Relevant' }))

  await waitFor(() => expect(api.patchSearchHit).toHaveBeenCalledWith('ws-1', 'h1', { stage1_status: 'relevant' }))
})

test('clicking Snowball from the ⋮ menu seeds the mutation with this hit, not a paper id', async () => {
  const snowballSpy = vi.spyOn(api, 'snowball').mockResolvedValue({ new_hits: 0, skipped_seeds: [], errors: {} })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  fireEvent.pointerDown(pool().getByRole('button', { name: 'Result actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Find citing & cited papers' }))

  await waitFor(() =>
    expect(snowballSpy).toHaveBeenCalledWith('ws-1', { seed_hit_ids: ['h1'], backward: true, forward: true }),
  )
})

test('a successful snowball from the hit menu reports the new-hit count near the pool', async () => {
  vi.spyOn(api, 'snowball').mockResolvedValue({ new_hits: 2, skipped_seeds: [], errors: {} })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  fireEvent.pointerDown(pool().getByRole('button', { name: 'Result actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Find citing & cited papers' }))

  expect(await screen.findByRole('status')).toHaveTextContent('Found 2 new papers')
})

test('reviewing a hit patches it into the pool in place, without re-fetching the pool', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  const callsBeforeClick = vi.mocked(api.listSearchHits).mock.calls.length

  fireEvent.pointerDown(pool().getByRole('button', { name: 'Result actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Relevant' }))

  await waitFor(() => expect(api.patchSearchHit).toHaveBeenCalled())
  expect(api.listSearchHits).toHaveBeenCalledTimes(callsBeforeClick)
})

test('picking a reason under Not relevant… sends stage1_status and the reason together', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  fireEvent.pointerDown(pool().getByRole('button', { name: 'Result actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Not relevant…' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Duplicate' }))

  await waitFor(() =>
    expect(api.patchSearchHit).toHaveBeenCalledWith('ws-1', 'h1', {
      stage1_status: 'not_relevant',
      stage1_exclude_reason: 'duplicate',
    }),
  )
})

test('a failed review shows an error message', async () => {
  vi.spyOn(api, 'patchSearchHit').mockRejectedValue(new Error('Review failed'))
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  fireEvent.pointerDown(pool().getByRole('button', { name: 'Result actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Maybe' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Review failed')
})

test('checking a hit and clicking Mark relevant bulk-reviews just that one and clears the selection', async () => {
  const hits: Hit[] = [
    { ...baseHit, id: 'h1', title: 'First', normalized_title: 'first' },
    { ...baseHit, id: 'h2', title: 'Second', normalized_title: 'second' },
  ]
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: hits, next_cursor: null })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('First')

  fireEvent.click(pool().getByRole('checkbox', { name: 'Select First' }))
  expect(screen.getByText('1 selected')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Mark relevant' }))

  await waitFor(() =>
    expect(api.bulkPatchSearchHits).toHaveBeenCalledWith('ws-1', { hit_ids: ['h1'], stage1_status: 'relevant' }),
  )
  expect(screen.queryByText('1 selected')).not.toBeInTheDocument() // selection bar is gone once cleared
})

test('select-all-visible checks every row, and Mark not relevant is disabled until a reason is picked', async () => {
  const hits: Hit[] = [
    { ...baseHit, id: 'h1', title: 'First', normalized_title: 'first' },
    { ...baseHit, id: 'h2', title: 'Second', normalized_title: 'second' },
  ]
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: hits, next_cursor: null })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('First')

  fireEvent.click(screen.getByRole('checkbox', { name: 'Select all visible results' }))
  expect(screen.getByText('2 selected')).toBeInTheDocument()

  const notRelevantButton = screen.getByRole('button', { name: /Mark not relevant/ })
  expect(notRelevantButton).toBeDisabled()

  fireEvent.change(screen.getByRole('combobox', { name: 'Exclusion reason for selected results' }), {
    target: { value: 'duplicate' },
  })
  fireEvent.click(notRelevantButton)

  await waitFor(() =>
    expect(api.bulkPatchSearchHits).toHaveBeenCalledWith('ws-1', {
      hit_ids: ['h1', 'h2'],
      stage1_status: 'not_relevant',
      stage1_exclude_reason: 'duplicate',
    }),
  )
})

test('a failed bulk review shows an error message', async () => {
  vi.spyOn(api, 'bulkPatchSearchHits').mockRejectedValue(new Error('Bulk review failed'))
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')

  fireEvent.click(pool().getByRole('checkbox', { name: 'Select a paper about llms' }))
  fireEvent.click(screen.getByRole('button', { name: 'Mark relevant' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Bulk review failed')
})

test('stays virtualized: a large hit pool renders far fewer rows than it has hits', async () => {
  const manyHits: Hit[] = Array.from({ length: 200 }, (_, i) => ({ ...baseHit, id: `h${i}`, normalized_title: `hit-${i}` }))
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: manyHits, next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('hit-0')

  const rowMenuButtons = pool().getAllByRole('button', { name: 'Result actions' })
  expect(rowMenuButtons.length).toBeGreaterThan(0)
  expect(rowMenuButtons.length).toBeLessThan(50)
})

test('at the bottom with no known next page, real new progress triggers exactly one refetch — never on its own', async () => {
  // A single hit with next_cursor: null means hasNextPage is false from the very first render, and a 1-item
  // list is trivially "scrolled to the bottom" — this isolates the fallback path (no known next page, but the
  // worker found more) from the ordinary fetchNextPage path, which a bigger pool would also exercise.
  const runAt = (arxivRawCount: number) => ({
    id: 'run-1', workspace_id: 'ws-1', query_text: 'q', filters_json: {}, sources_json: ['arxiv'],
    status: 'running', started_at: '2026-09-24T00:00:00Z', stopped_at: null,
    stats_json: { per_source_raw_count: { arxiv: arxivRawCount } },
  })

  const { client, rerender } = renderWithClient(<HitTable workspaceId="ws-1" run={runAt(10) as never} />)
  await pool().findByText('a paper about llms')
  expect(api.listSearchHits).toHaveBeenCalledTimes(1) // the first run tick only sets a baseline, nothing to refetch yet

  const rerenderWithClient = (run: unknown) =>
    rerender(
      <QueryClientProvider client={client}>
        <HitTable workspaceId="ws-1" run={run as never} />
      </QueryClientProvider>,
    )

  // A poll tick reporting the same total (nothing new) must not trigger a refetch.
  rerenderWithClient(runAt(10))
  await waitFor(() => expect(pool().getByText('a paper about llms')).toBeInTheDocument())
  expect(api.listSearchHits).toHaveBeenCalledTimes(1)

  // Real new progress (raw count grew) while sitting at the bottom triggers exactly one refetch.
  rerenderWithClient(runAt(25))
  await waitFor(() => expect(api.listSearchHits).toHaveBeenCalledTimes(2))

  // Acknowledged — a further tick with no additional progress must not trigger yet another one.
  rerenderWithClient(runAt(25))
  await new Promise((resolve) => setTimeout(resolve, 10))
  expect(api.listSearchHits).toHaveBeenCalledTimes(2)
})

test('the count says how many results there are and that they come from every search', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  expect(screen.getByText('1 result from all searches')).toBeInTheDocument()
  fireEvent.change(screen.getByRole('textbox', { name: 'Search results' }), { target: { value: 'llms' } })
  expect(screen.getByText('1 of 1 result')).toBeInTheDocument()
})

test('with more pages to load the count has a plus, so it never reads as the total', async () => {
  vi.spyOn(api, 'listSearchHits')
    .mockResolvedValueOnce({ items: [baseHit], next_cursor: 'c2' })
    .mockReturnValue(new Promise(() => {})) // the next page never comes
  renderWithClient(<HitTable workspaceId="ws-1" />)
  expect(await screen.findByText('1+ results from all searches')).toBeInTheDocument()
})

test('in AI score order it says how many results the AI has not rated', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" unrated={12741} />)
  await pool().findByText('a paper about llms')
  expect(screen.queryByText(/have no AI rating/)).toBeNull()
  expect(screen.queryByLabelText('Score ≥')).toBeNull() // it belongs to the AI's scores, so it shows with them
  fireEvent.change(screen.getByLabelText('Sort results'), { target: { value: 'ai' } })
  expect(screen.getByText('12,741 results have no AI rating.')).toBeInTheDocument()
  expect(screen.getByLabelText('Score ≥')).toBeInTheDocument()
})

test('a failed import shows an error message', async () => {
  vi.spyOn(api, 'importSearchHits').mockRejectedValue(new Error('Import failed'))
  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('a paper about llms')

  fireEvent.click(panel.getByRole('button', { name: 'Add PDF' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Import failed')
})

test('two simultaneous mutation errors collapse to one status line, not a stack of two', async () => {
  vi.spyOn(api, 'bulkPatchSearchHits').mockRejectedValue(new Error('Bulk review failed'))
  vi.spyOn(api, 'importSearchHits').mockRejectedValue(new Error('Import failed'))
  renderWithClient(<HitTable workspaceId="ws-1" />)
  const panel = await preview()
  await panel.findByText('a paper about llms')
  fireEvent.click(panel.getByRole('button', { name: 'Add PDF' }))
  await screen.findByRole('alert') // the import error lands first

  fireEvent.click(pool().getByRole('checkbox', { name: 'Select a paper about llms' }))
  fireEvent.click(screen.getByRole('button', { name: 'Mark relevant' }))

  // bulkPatch outranks importHits in the priority order, and only one alert is ever on screen at once.
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Bulk review failed'))
  expect(screen.getAllByRole('alert')).toHaveLength(1)
})

const relevantHit = (n: number): Hit => ({ ...baseHit, id: `r${n}`, normalized_title: `relevant paper ${n}`, stage1_status: 'relevant', peer_review: 'unknown' })
const importButton = () => screen.findByRole('button', { name: /^Import (\d+ relevant results?|all relevant results)$/ })

test('import shows how many it will import', async () => {
  const items = [1, 2, 3].map(relevantHit).concat({ ...relevantHit(9), acquisition_status: 'imported' }, { ...relevantHit(8), acquisition_status: 'failed' })
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items, next_cursor: null })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await waitFor(async () => expect(await importButton()).toHaveTextContent('Import 4 relevant results'))
  expect(await importButton()).toHaveAttribute('data-variant', 'outline')
})

test('import says "result" for one', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [relevantHit(1)], next_cursor: null })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  expect(await screen.findByRole('button', { name: 'Import 1 relevant result' })).toBeEnabled()
})

test('the text filter does not change the import count', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [1, 2, 3].map(relevantHit), next_cursor: null })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await screen.findByRole('button', { name: 'Import 3 relevant results' })
  fireEvent.change(screen.getByLabelText('Search results'), { target: { value: 'paper 1' } })
  expect(screen.getByRole('button', { name: 'Import 3 relevant results' })).toBeInTheDocument()
})

test('with a next page the import has no number', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [relevantHit(1)], next_cursor: 'c2' })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await waitFor(async () => expect(await screen.findByRole('button', { name: 'Import all relevant results' })).toBeEnabled())
})

test('import is disabled with a reason at zero', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  const button = await screen.findByRole('button', { name: 'Import 0 relevant results' })
  expect(button).toBeDisabled()
  expect(button).toHaveAttribute('title', 'No relevant results waiting to be imported')
  expect(document.getElementById(button.getAttribute('aria-describedby')!)).toHaveTextContent(
    'No relevant results waiting to be imported',
  )
})

test('while the pool is loading or failed, import is the unnumbered label, disabled, with no "none waiting" reason', async () => {
  vi.spyOn(api, 'listSearchHits').mockRejectedValue(new Error('boom'))
  renderWithClient(<HitTable workspaceId="ws-1" />)
  const button = await screen.findByRole('button', { name: 'Import all relevant results' })
  expect(button).toBeDisabled()
  expect(button).not.toHaveAttribute('title')
  expect(screen.queryByText('No relevant results waiting to be imported')).not.toBeInTheDocument()
})

test('only one primary button: the HitTable toolbar has no primary of its own', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [relevantHit(1)], next_cursor: null })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  const toolbar = (await importButton()).parentElement!
  // "Suggest for unscreened results" (ScreeningAssist) is the primary; nothing in this toolbar competes with it.
  expect(toolbar.querySelectorAll('button[data-variant="default"]')).toHaveLength(0)
})

test('an empty list shows its message in place of a blank list box', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [], next_cursor: null })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  const message = await screen.findByText('No results yet: run a search above.')
  expect(message.closest('[aria-label="Result list"]')).not.toBeNull()
})

test('the toolbar wraps so 390 px has no horizontal scroll', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  expect((await importButton()).parentElement!).toHaveClass('flex-wrap')
})

test('"Import N relevant results" imports every hit still pending in the pool, not just one', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [relevantHit(1)], next_cursor: null })
  vi.spyOn(api, 'importSearchHits').mockResolvedValue({ imported: 1, failed: 0 })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('relevant paper 1')

  fireEvent.click(await importButton())

  await waitFor(() => expect(api.importSearchHits).toHaveBeenCalledWith('ws-1', undefined))
})

test('a failed bulk import shows an error message', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [relevantHit(1)], next_cursor: null })
  vi.spyOn(api, 'importSearchHits').mockRejectedValue(new Error('Bulk import failed'))
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('relevant paper 1')

  fireEvent.click(await importButton())

  expect(await screen.findByRole('alert')).toHaveTextContent('Bulk import failed')
})

const clearOld = async () => {
  fireEvent.pointerDown(screen.getByRole('button', { name: 'More' }), { button: 0, ctrlKey: false })
  return screen.findByRole('menuitem', { name: 'Clear old results' })
}

test('"Clear old results" sits behind More and asks for confirmation before deleting anything', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(false)
  vi.spyOn(api, 'clearSearchHits').mockResolvedValue({ deleted: 5 })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  expect(screen.queryByRole('button', { name: 'Clear old results' })).toBeNull()

  const clear = await clearOld()
  // it reaches past this view, so an empty list here does not make it look broken
  expect(clear).toHaveAttribute('title', 'Clears results not yet imported, from every run')
  fireEvent.click(clear)

  expect(window.confirm).toHaveBeenCalled()
  expect(api.clearSearchHits).not.toHaveBeenCalled()
})

test('confirming "Clear old results" deletes the not-yet-imported hits', async () => {
  vi.spyOn(api, 'clearSearchHits').mockResolvedValue({ deleted: 5 })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')

  fireEvent.click(await clearOld())

  await waitFor(() => expect(api.clearSearchHits).toHaveBeenCalledWith('ws-1'))
})

test('a failed clear shows an error message', async () => {
  vi.spyOn(api, 'clearSearchHits').mockRejectedValue(new Error('Clear failed'))
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')

  fireEvent.click(await clearOld())

  expect(await screen.findByRole('alert')).toHaveTextContent('Clear failed')
})

test('lists hits in ranked order when "Most likely relevant first" is chosen', async () => {
  // hitA has an abstract, hitB none: found order's hasPdfOrAbstract sort puts hitA first, so only the ranked
  // order (server-supplied, unsorted client-side) puts hitB first — the thing this test actually exercises.
  const hitA: Hit = { ...baseHit, id: 'h1', title: 'Has Abstract', abstract: 'A summary.' }
  const hitB: Hit = { ...baseHit, id: 'h2', title: 'No Abstract' }
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [hitA, hitB], next_cursor: null })
  vi.spyOn(api, 'rankedSearchHits').mockResolvedValue({
    items: [hitB, hitA], trained: true, total_unscreened: 2, streak: 0, threshold: 50, show_stop_hint: false,
  })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Has Abstract')

  fireEvent.change(screen.getByLabelText('Sort results'), { target: { value: 'ranked' } })

  await waitFor(() => {
    const titles = [...document.querySelectorAll('[data-slot="context-menu-trigger"]')].map((r) => r.textContent)
    expect(titles[0]).toContain(hitB.title)
    expect(titles[1]).toContain(hitA.title)
  })
})

test('lists hits newest publication first when "Newest publication first" is chosen, with no year last', async () => {
  const older: Hit = { ...baseHit, id: 'h1', title: 'Older Paper', year: 2018 }
  const newer: Hit = { ...baseHit, id: 'h2', title: 'Newer Paper', year: 2023 }
  const noYear: Hit = { ...baseHit, id: 'h3', title: 'No Year Paper', year: null }
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [older, newer, noYear], next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Older Paper')

  fireEvent.change(screen.getByLabelText('Sort results'), { target: { value: 'year' } })

  await waitFor(() => {
    const titles = [...document.querySelectorAll('[data-slot="context-menu-trigger"]')].map((r) => r.textContent)
    expect(titles[0]).toContain(newer.title)
    expect(titles[1]).toContain(older.title)
    expect(titles[2]).toContain(noYear.title)
  })
})

test('the preview panel can be dragged wider with its resize handle, and remembers the width', async () => {
  localStorage.removeItem('paperlab-hit-preview-width')
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await preview()
  const handle = screen.getByRole('separator', { name: 'Resize preview' })
  expect(handle).toHaveAttribute('aria-valuenow', '352')

  fireEvent.keyDown(handle, { key: 'ArrowLeft' })

  expect(handle).toHaveAttribute('aria-valuenow', '368')
  expect(localStorage.getItem('paperlab-hit-preview-width')).toBe('368')
})

const suggested: Hit = {
  ...baseHit, id: 'h1', title: 'Sleep trial', suggestion: 'include', suggestion_relevance: 4, suggestion_confidence: 'high',
}

test('the AI score order asks the server for sort=ai, and Score ≥ sends min_relevance', async () => {
  localStorage.clear()
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  fireEvent.change(screen.getByLabelText('Sort results'), { target: { value: 'ai' } })
  await waitFor(() => expect(api.listSearchHits).toHaveBeenCalledWith('ws-1', expect.objectContaining({ sort: 'ai' })))
  fireEvent.change(screen.getByLabelText('Score ≥'), { target: { value: '4' } })
  await waitFor(() =>
    expect(api.listSearchHits).toHaveBeenCalledWith('ws-1', expect.objectContaining({ sort: 'ai', min_relevance: 4 })),
  )
})

test('the side panel accepts the AI suggestion for just that hit', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [suggested], next_cursor: null })
  vi.spyOn(api, 'acceptSuggestions').mockResolvedValue({ accepted: 1, skipped: [] })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  const button = (await preview()).getByRole('button', { name: 'Accept AI suggestion: Sleep trial' })
  expect(button).toHaveTextContent(/^Accept$/)
  fireEvent.click(button)
  await waitFor(() => expect(api.acceptSuggestions).toHaveBeenCalledWith('ws-1', ['h1']))
})

test('the row menu says what the AI suggests, warnings included, and accepts it', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({
    items: [{ ...suggested, suggestion_relevance: 5, suggestion_confidence: 'low' } as Hit], next_cursor: null,
  })
  vi.spyOn(api, 'acceptSuggestions').mockResolvedValue({ accepted: 1, skipped: [] })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  fireEvent.pointerDown(await pool().findByRole('button', { name: 'Result actions' }), { button: 0, ctrlKey: false })
  const menu = within(await screen.findByRole('menu'))
  expect(menu.getByText('AI suggests: include · 5/5 · low confidence')).toBeInTheDocument()
  fireEvent.click(menu.getByRole('menuitem', { name: 'Accept AI suggestion' }))
  await waitFor(() => expect(api.acceptSuggestions).toHaveBeenCalledWith('ws-1', ['h1']))
})

test('A accepts the previewed suggestion once: not with a shortcut, a held key, or nothing to accept', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({
    items: [suggested, { ...suggested, id: 'h2', title: 'Unsure one', suggestion: 'unsure' }], next_cursor: null,
  })
  vi.spyOn(api, 'acceptSuggestions').mockResolvedValue({ accepted: 1, skipped: [] })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Sleep trial')
  const list = screen.getByLabelText('Result list')
  fireEvent.keyDown(list, { key: 'a', metaKey: true }) // select all, the browser's
  fireEvent.keyDown(list, { key: 'a', repeat: true })
  fireEvent.keyDown(list, { key: 'a' })
  await waitFor(() => expect(api.acceptSuggestions).toHaveBeenCalledWith('ws-1', ['h1']))
  fireEvent.click(pool().getByText('Unsure one'))
  fireEvent.keyDown(list, { key: 'a' })
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(api.acceptSuggestions).toHaveBeenCalledTimes(1)
})

test('no raw reason code renders in the bulk bar or the preview select', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [baseHit as never], next_cursor: null })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select all visible results' }))
  for (const name of ['Exclusion reason for selected results', 'Exclusion reason']) {
    const options = within(screen.getByRole('combobox', { name })).getAllByRole('option').map((o) => o.textContent ?? '')
    expect(options).toContain('Wrong topic')
    expect(options).toContain("Can't access")
    expect(options.filter((text) => /\b[a-z]+_[a-z_]+\b/.test(text))).toEqual([])
  }
})

test('an excluded row says "Not relevant", never the raw status code', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({
    items: [{ ...baseHit, stage1_status: 'not_relevant', stage1_exclude_reason: 'wrong_topic' } as never],
    next_cursor: null,
  })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  expect(pool().getByText('Not relevant')).toBeInTheDocument()
  expect(screen.getByLabelText('Result list').textContent).not.toMatch(/\b[a-z]+_[a-z_]+\b/)
})

test('no Accept button on a decided row or an unsure suggestion', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({
    items: [
      { ...suggested, id: 'a', title: 'Decided', stage1_status: 'relevant' },
      { ...suggested, id: 'b', title: 'Unsure one', suggestion: 'unsure' },
    ],
    next_cursor: null,
  })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  fireEvent.click(await pool().findByText('Decided'))
  expect(screen.queryByRole('button', { name: /^Accept AI suggestion:/ })).toBeNull()
  fireEvent.click(pool().getByText('Unsure one'))
  expect(screen.queryByRole('button', { name: /^Accept AI suggestion:/ })).toBeNull()
})

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

test('the AI suggestion term sits once beside the bulk Accept button', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [suggested], next_cursor: null })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  fireEvent.click(await pool().findByRole('checkbox', { name: 'Select Sleep trial' }))
  const info = screen.getAllByRole('button', { name: 'What is an AI suggestion?' })
  expect(info).toHaveLength(1)
  fireEvent.click(info[0])
  expect(screen.getByRole('tooltip')).toHaveTextContent(GLOSSARY.aiSuggestion)
})

test('Accept AI suggestions in the bulk bar sends the selected ids and reports accepted and skipped', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [suggested], next_cursor: null })
  vi.spyOn(api, 'acceptSuggestions').mockResolvedValue({ accepted: 3, skipped: ['x', 'y'] })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  fireEvent.click(await pool().findByRole('checkbox', { name: 'Select Sleep trial' }))
  fireEvent.click(screen.getByRole('button', { name: 'Accept AI suggestions' }))
  await waitFor(() => expect(api.acceptSuggestions).toHaveBeenCalledWith('ws-1', ['h1']))
  expect(await screen.findByText('Accepted 3, skipped 2')).toBeInTheDocument()
})

test('a failed accept shows the error', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [suggested], next_cursor: null })
  vi.spyOn(api, 'acceptSuggestions').mockRejectedValue(new Error('Accept failed'))
  renderWithClient(<HitTable workspaceId="ws-1" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Accept AI suggestion: Sleep trial' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Accept failed')
})

test('a failed hits query shows the error and Retry, not the empty copy', async () => {
  vi.spyOn(api, 'listSearchHits').mockRejectedValue(new Error('Hits are down.'))
  renderWithClient(<HitTable workspaceId="ws-1" />)
  expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
  expect(screen.getByText('Hits are down.')).toBeInTheDocument()
  expect(screen.queryByText('No results yet: run a search above.')).not.toBeInTheDocument()
})

test('Score ≥ is not a filter in ranked order, where it does nothing', async () => {
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [], next_cursor: null })
  vi.spyOn(api, 'rankedSearchHits').mockResolvedValue({
    items: [], trained: true, total_unscreened: 0, streak: 0, threshold: 50, show_stop_hint: false,
  })
  renderWithClient(<HitTable workspaceId="ws-1" />)
  fireEvent.change(screen.getByLabelText('Sort results'), { target: { value: 'ai' } })
  fireEvent.change(screen.getByLabelText('Score ≥'), { target: { value: '4' } })
  expect(await screen.findByRole('heading', { name: 'No results match these filters.' })).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Sort results'), { target: { value: 'ranked' } })
  expect(await screen.findByRole('heading', { name: 'No results yet: run a search above.' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
})

// M71: below `sm` a row gives its title the whole first line and wraps the chips onto a second; desktop is unchanged.
function stubWidth(narrow: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: narrow && query === '(max-width: 639px)', media: query,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }))  // fmt: skip
}

const rowOf = (title: HTMLElement) => title.closest('[aria-selected]') as HTMLElement

test('at desktop width a result row stays one 44 px line', async () => {
  stubWidth(false)
  renderWithClient(<HitTable workspaceId="ws-1" />)
  const row = rowOf(await within(await screen.findByLabelText('Result list')).findByText('a paper about llms'))

  expect(row.style.height).toBe('44px')
  expect(row.className).not.toContain('flex-wrap')
  vi.unstubAllGlobals()
})

test('below sm a result row gives the title the first line and wraps its chips under it', async () => {
  stubWidth(true)
  renderWithClient(<HitTable workspaceId="ws-1" />)
  const title = await within(await screen.findByLabelText('Result list')).findByText('a paper about llms')
  const row = rowOf(title)

  // measured, not fixed: a row whose suggestion chips need a third line grows instead of spilling onto the next
  expect([row.style.height, row.style.minHeight, row.dataset.index]).toEqual(['', '72px', '0'])
  expect(row.className).toContain('flex-wrap')
  expect(title.className).toContain('basis-[calc(100%-2rem)]')
  vi.unstubAllGlobals()
})

test('while results load, the count says so instead of "0 results"', async () => {
  vi.spyOn(api, 'listSearchHits').mockReturnValue(new Promise(() => {}))
  renderWithClient(<HitTable workspaceId="ws-1" />)
  expect(await screen.findByText(/Loading results…/)).toBeInTheDocument()
  expect(screen.queryByText(/0 results/)).not.toBeInTheDocument()
})

test('the inbox lists only what a saved search found since the last look, and can go back to every result', async () => {
  const onLeaveInbox = vi.fn()
  const inbox = { savedSearchId: 's1', query: 'llm code review', since: '2026-10-02T00:00:00Z' }
  renderWithClient(<HitTable workspaceId="ws-1" inbox={inbox} onLeaveInbox={onLeaveInbox} />)
  expect(await pool().findByText('a paper about llms')).toBeInTheDocument()
  expect(api.listSearchHits).toHaveBeenCalledWith('ws-1', expect.objectContaining({
    saved_search_id: 's1', found_after: '2026-10-02T00:00:00Z',
  }))
  expect(screen.getByText(/New from “llm code review”/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Show all results' }))
  expect(onLeaveInbox).toHaveBeenCalled()
})

test('the ranked sort ranks only the inbox finds, trained on every decision', async () => {
  localStorage.setItem('paperlab-hit-sort:ws-1', 'ranked')
  const ranked = vi.spyOn(api, 'rankedSearchHits').mockResolvedValue({
    items: [baseHit], trained: true, total_unscreened: 1, streak: 0, threshold: 0, show_stop_hint: false,
  } as never)
  const inbox = { savedSearchId: 's1', query: 'q', since: '2026-10-02T00:00:00Z' }
  renderWithClient(<HitTable workspaceId="ws-1" inbox={inbox} onLeaveInbox={() => {}} />)
  expect(await pool().findByText('a paper about llms')).toBeInTheDocument()
  expect(ranked).toHaveBeenCalledWith('ws-1', 200, { saved_search_id: 's1', found_after: '2026-10-02T00:00:00Z' })
})

test('on the result list, N opens the reason picker; Enter there marks it not relevant and returns to the list', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  const list = screen.getByLabelText('Result list')
  fireEvent.keyDown(list, { key: 'n' })
  const reason = screen.getByLabelText('Exclusion reason')
  expect(document.activeElement).toBe(reason)
  fireEvent.keyDown(reason, { key: 'Enter' }) // no reason yet: nothing to send
  fireEvent.change(reason, { target: { value: 'wrong_topic' } })
  fireEvent.keyDown(reason, { key: 'Enter' })
  await waitFor(() => expect(api.patchSearchHit).toHaveBeenCalledWith('ws-1', 'h1', { stage1_status: 'not_relevant', stage1_exclude_reason: 'wrong_topic' }))
  expect(api.patchSearchHit).toHaveBeenCalledTimes(1)
  expect(document.activeElement).toBe(list)
  // Escape backs out of the picker without deciding.
  fireEvent.keyDown(list, { key: 'n' })
  fireEvent.keyDown(screen.getByLabelText('Exclusion reason'), { key: 'Escape' })
  expect(document.activeElement).toBe(list)
  expect(api.patchSearchHit).toHaveBeenCalledTimes(1)
})

test('on the result list, R marks the previewed result relevant and M marks it maybe', async () => {
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('a paper about llms')
  const list = screen.getByLabelText('Result list')
  fireEvent.keyDown(list, { key: 'r' })
  await waitFor(() => expect(api.patchSearchHit).toHaveBeenCalledWith('ws-1', 'h1', { stage1_status: 'relevant' }))
  fireEvent.keyDown(list, { key: 'm' })
  await waitFor(() => expect(api.patchSearchHit).toHaveBeenCalledWith('ws-1', 'h1', { stage1_status: 'maybe' }))
  fireEvent.keyDown(list, { key: 'r', metaKey: true }) // a shortcut of the browser's, not ours
  fireEvent.keyDown(list, { key: 'm', repeat: true }) // a held key sends one decision, not one per repeat
  // A row menu is portaled out of the list, but its keys still bubble through React: typing there must not decide.
  fireEvent.pointerDown(within(list).getAllByRole('button', { name: 'Result actions' })[0], { button: 0, ctrlKey: false })
  fireEvent.keyDown(await screen.findByRole('menu'), { key: 'r' })
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(api.patchSearchHit).toHaveBeenCalledTimes(2)
})

// The spot-check offered once the ranking's stop hint shows: five random picks, decided like any other result.
const pick = (id: string, title: string): Hit => ({ ...baseHit, id, title, normalized_title: title })
const hinted = (over = {}) => ({
  items: [pick('top', 'Top ranked')], trained: true, total_unscreened: 40, streak: 50, threshold: 50, show_stop_hint: true, ...over,
})
const sample = (over = {}) => ({
  items: [pick('p1', 'Random pick one'), pick('p2', 'Random pick two')], size: 2, checked: 0, relevant: 0,
  as_of: '2026-12-13T01:02:03.000004Z', ...over,
})

async function startSpotCheck() {
  localStorage.setItem('paperlab-hit-sort:ws-1', 'ranked')
  const view = renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Top ranked')
  fireEvent.click(screen.getByRole('button', { name: 'Check 5 at random' }))
  await pool().findByText('Random pick one')
  return view
}

test('a spot-check lists only its picks, even past a filter typed before it', async () => {
  vi.spyOn(api, 'rankedSearchHits').mockResolvedValue(hinted())
  const spotCheck = vi.spyOn(api, 'spotCheck').mockResolvedValue(sample())
  localStorage.setItem('paperlab-hit-sort:ws-1', 'ranked')
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Top ranked')
  fireEvent.change(screen.getByLabelText('Search results'), { target: { value: 'ranked' } })
  fireEvent.click(screen.getByRole('button', { name: 'Check 5 at random' }))
  expect(await pool().findByText('Random pick one')).toBeInTheDocument()
  expect(pool().queryByText('Top ranked')).not.toBeInTheDocument()
  expect(spotCheck.mock.calls[0]).toEqual(['ws-1'])
  fireEvent.click(screen.getByRole('button', { name: 'Back to the ranking' }))
  expect(await pool().findByText('Top ranked')).toBeInTheDocument()
})

test('starting a spot-check moves the keyboard to the list, so R, M and N work at once', async () => {
  vi.spyOn(api, 'rankedSearchHits').mockResolvedValue(hinted())
  vi.spyOn(api, 'spotCheck').mockResolvedValue(sample())
  await startSpotCheck()
  expect(screen.getByLabelText('Result list')).toHaveFocus() // the button that had it is gone
  fireEvent.click(screen.getByRole('button', { name: 'Back to the ranking' }))
  expect(screen.getByLabelText('Result list')).toHaveFocus()
})

test('going back while more picks are loading stays back', async () => {
  vi.spyOn(api, 'rankedSearchHits').mockResolvedValue(hinted())
  const spotCheck = vi.spyOn(api, 'spotCheck').mockResolvedValue(sample({ items: [], checked: 2 }))
  localStorage.setItem('paperlab-hit-sort:ws-1', 'ranked')
  renderWithClient(<HitTable workspaceId="ws-1" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Check 5 at random' }))
  const more = await screen.findByRole('button', { name: 'Check 5 more' })
  let arrive = (_: ReturnType<typeof sample>) => {}
  spotCheck.mockReturnValue(new Promise((resolve) => { arrive = resolve }))
  fireEvent.click(more)
  await waitFor(() => expect(more).toBeDisabled())
  fireEvent.click(screen.getByRole('button', { name: 'Back to the ranking' }))
  await act(async () => arrive(sample({ as_of: '2026-12-13T02:00:00Z' })))
  expect(await pool().findByText('Top ranked')).toBeInTheDocument()
  expect(pool().queryByText('Random pick one')).not.toBeInTheDocument()
})

test('a decision refreshes the same sample, and its result stays once the hint is gone', async () => {
  const ranked = vi.spyOn(api, 'rankedSearchHits').mockResolvedValue(hinted())
  const spotCheck = vi.spyOn(api, 'spotCheck').mockResolvedValue(sample())
  await startSpotCheck()
  ranked.mockResolvedValue(hinted({ streak: 0, show_stop_hint: false })) // a relevant pick restarts the streak
  spotCheck.mockResolvedValue(sample({ items: [], checked: 2, relevant: 1 }))
  fireEvent.keyDown(screen.getByLabelText('Result list'), { key: 'r' })
  expect(await screen.findByText('1 of the 2 looked relevant: keep screening.')).toBeInTheDocument()
  expect(api.patchSearchHit).toHaveBeenCalledWith('ws-1', 'p1', { stage1_status: 'relevant' })
  expect(spotCheck).toHaveBeenLastCalledWith('ws-1', '2026-12-13T01:02:03.000004Z')
  expect(screen.getByRole('heading', { name: 'You checked all 2.' })).toBeInTheDocument()
  expect(screen.queryByText(/No results yet/)).not.toBeInTheDocument()
})

test('opening a saved search\'s inbox during a spot-check lists the inbox, not the picks', async () => {
  vi.spyOn(api, 'rankedSearchHits').mockResolvedValue(hinted())
  vi.spyOn(api, 'spotCheck').mockResolvedValue(sample())
  const { client, rerender } = await startSpotCheck()
  const inbox = { savedSearchId: 's1', query: 'q', since: '2026-10-02T00:00:00Z' }
  rerender(<QueryClientProvider client={client}><HitTable workspaceId="ws-1" inbox={inbox} onLeaveInbox={() => {}} /></QueryClientProvider>)
  expect(await pool().findByText('Top ranked')).toBeInTheDocument()
  expect(pool().queryByText('Random pick one')).not.toBeInTheDocument()
})

test('leaving ranked order ends the spot-check', async () => {
  vi.spyOn(api, 'rankedSearchHits').mockResolvedValue(hinted())
  vi.spyOn(api, 'spotCheck').mockResolvedValue(sample())
  await startSpotCheck()
  fireEvent.change(screen.getByLabelText('Sort results'), { target: { value: 'found' } })
  expect(await pool().findByText('a paper about llms')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Sort results'), { target: { value: 'ranked' } })
  expect(await pool().findByText('Top ranked')).toBeInTheDocument()
})

test('a spot-check that cannot start says so and leaves the ranking in place', async () => {
  vi.spyOn(api, 'rankedSearchHits').mockResolvedValue(hinted())
  vi.spyOn(api, 'spotCheck').mockRejectedValue(new Error('Server is down'))
  localStorage.setItem('paperlab-hit-sort:ws-1', 'ranked')
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Top ranked')
  fireEvent.click(screen.getByRole('button', { name: 'Check 5 at random' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Server is down')
  expect(pool().getByText('Top ranked')).toBeInTheDocument()
})

test('no spot-check without the hint, nor in a saved search\'s inbox, whose list is not the whole pool', async () => {
  localStorage.setItem('paperlab-hit-sort:ws-1', 'ranked')
  const ranked = vi.spyOn(api, 'rankedSearchHits').mockResolvedValue(hinted({ streak: 3, show_stop_hint: false }))
  const { unmount } = renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Top ranked')
  expect(screen.queryByRole('button', { name: /at random/ })).not.toBeInTheDocument()
  unmount()
  ranked.mockResolvedValue(hinted())
  renderWithClient(<HitTable workspaceId="ws-1" inbox={{ savedSearchId: 's1', query: 'q', since: '2026-10-02T00:00:00Z' }} onLeaveInbox={() => {}} />)
  await pool().findByText('Top ranked')
  expect(screen.queryByRole('button', { name: /at random/ })).not.toBeInTheDocument()
})

test('clearing old results refreshes the ranked list too', async () => {
  vi.spyOn(api, 'clearSearchHits').mockResolvedValue({ deleted: 5 })
  const ranked = vi.spyOn(api, 'rankedSearchHits').mockResolvedValue(hinted())
  localStorage.setItem('paperlab-hit-sort:ws-1', 'ranked')
  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Top ranked')
  ranked.mockResolvedValue(hinted({ items: [], total_unscreened: 0, show_stop_hint: false }))
  fireEvent.click(await clearOld())
  await waitFor(() => expect(pool().queryByText('Top ranked')).not.toBeInTheDocument())
})

test('best for this workspace is the default: it asks the server for that order and keeps it', async () => {
  const hits: Hit[] = [
    { ...baseHit, id: 'h1', title: 'Top Bare Paper', normalized_title: 'top bare paper', venue_tier: 1, venue_rank: 'CORE A*' },
    { ...baseHit, id: 'h2', title: 'Unranked With Abstract', normalized_title: 'unranked with abstract', abstract: 'x', venue_tier: 5, venue_rank: 'Unranked venue', query_match: false },
  ]
  const list = vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: hits, next_cursor: null })

  renderWithClient(<HitTable workspaceId="ws-1" />)
  await pool().findByText('Top Bare Paper')

  expect(list).toHaveBeenCalledWith('ws-1', expect.objectContaining({ sort: 'best' }))
  expect(screen.getByLabelText('Sort results')).toHaveValue('best')
  const text = screen.getByLabelText('Result list').textContent ?? ''
  expect(text.indexOf('Top Bare Paper')).toBeLessThan(text.indexOf('Unranked With Abstract'))
  expect(pool().getByText('CORE A*')).toBeInTheDocument()
  expect(pool().getByText('Partial match')).toBeInTheDocument()
})

const finishing = (stats: object) => (status: string) => ({ id: 'r1', status, stats_json: stats }) as unknown as SearchRun

test.each([
  ['a citation search, wherever the list is scrolled', { graph: { seeds: 3 } }, 400, 2],
  ['a keyword search while the list is at the top', { per_source_raw_count: { arxiv: 5 } }, 0, 2],
  ['not a keyword search while the reader is further down', { per_source_raw_count: { arxiv: 5 } }, 400, 1],
])('a finished search shows its results: %s', async (_name, stats, scrollTop, reads) => {
  const list = vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [baseHit], next_cursor: null })
  const run = finishing(stats)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const table = (status: string) => <QueryClientProvider client={client}><HitTable workspaceId="ws-1" run={run(status)} /></QueryClientProvider>
  const { rerender } = render(table('running'))
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1))
  const scroller = screen.getByLabelText('Result list')
  Object.defineProperty(scroller, 'scrollTop', { value: scrollTop, configurable: true })
  rerender(table('exhausted'))
  rerender(table('exhausted'))
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(list).toHaveBeenCalledTimes(reads)
})

test('opening a search that finished earlier reads the list once', async () => {
  const list = vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [baseHit], next_cursor: null })
  renderWithClient(<HitTable workspaceId="ws-1" run={finishing({ graph: {} })('exhausted')} />)
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(list).toHaveBeenCalledTimes(1)
})
