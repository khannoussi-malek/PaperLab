// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Paper } from '@/entities'
import { api } from '@/services/api'

vi.mock('@/features/triage/pdfCache', () => ({ useCachedPdf: () => ({ doc: null, error: null }), retainOnly: vi.fn(), prefetchPdf: vi.fn() })) // pdfjs needs a worker
vi.mock('@/features/reader/PdfPage', () => ({ PdfPage: () => null }))
vi.mock('../graph/hands/HandsMode', () => ({ default: () => null }))
vi.mock('./PaperPreview', () => ({ PaperPreview: () => <aside>preview</aside> }))
import { PaperList } from './PaperList'

const paper = { id: 'p1', title: 'Alpha cells', authors: [], year: null, status: 'ready', has_pdf: true, reading_pass: 0, triage: null } as unknown as Paper
afterEach(() => vi.restoreAllMocks())

it('a reading change from the row menu is sent with the library source', async () => {
  const put = vi.spyOn(api, 'setReading').mockResolvedValue(paper)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PaperList papers={[paper]} />
    </QueryClientProvider>
  )
  const trigger = screen.getByRole('button', { name: 'Paper actions' })
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
  fireEvent.keyDown(await screen.findByRole('menuitem', { name: 'Reading' }), { key: 'ArrowRight' })
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Later' }))
  await waitFor(() => expect(put).toHaveBeenCalledWith('p1', { triage: 'later' }, 'library'))
})

it('a row shows its title and byline, no page count and no label for a normal paper; its controls share the search row', () => {
  const normal = { ...paper, authors: ['Ada Lee'], year: 2020, venue: 'Sleep', page_count: 13, source_type: 'journal_article', peer_reviewed: 'true', evidence_access: 'full_text' } as Paper
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PaperList papers={[normal]} controls={<button type="button">Deck</button>} />
    </QueryClientProvider>
  )
  const row = document.querySelector('.paper-row')!
  expect(row).toHaveTextContent('Ada Lee · 2020 · Sleep')
  expect(row).not.toHaveTextContent(/13 pages|Journal article|Peer-reviewed|Full text/)
  expect(screen.getByRole('button', { name: 'Deck' }).parentElement).toContainElement(screen.getByRole('searchbox', { name: 'Search papers' }))
})
