// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/services/api'
import { GUIDED_KEY } from '@/lib/guidedGate'
import { EvidencePanel } from './EvidencePanel'

let reads: string[] = []
let summaryChecked = false
let sectionsPending = false
vi.mock('@/services/queries/quiz', () => ({ useSectionReads: () => ({ data: reads }) }))
vi.mock('@/services/queries/lenses', () => ({
  usePaperSections: () => ({
    isPending: sectionsPending,
    data: sectionsPending ? undefined : {
      sections: [
        { role: 'method', first_chunk_id: 's1', chunk_ids: [], title: 'A', source: 'user', page: 1, preview: '' },
        { role: 'results', first_chunk_id: 's2', chunk_ids: [], title: 'B', source: 'user', page: 3, preview: '' },
        { role: 'back', first_chunk_id: 's3', chunk_ids: [], title: 'C', source: 'user', page: 9, preview: '' },
      ],
    },
  }),
}))
vi.mock('@/services/queries/notes', () => ({ useNotes: () => ({ data: [{ id: 'n1', kind: 'summary' }] }) }))
vi.mock('@/services/queries/noteChecks', () => ({
  usePaperChecks: () => ({ data: summaryChecked ? [{ note_id: 'n1' }] : [] }),
}))

const renderPanel = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <EvidencePanel paperId="p1" onShowRegion={vi.fn()} />
    </QueryClientProvider>,
  )

beforeEach(() => {
  reads = []
  summaryChecked = false
  sectionsPending = false
  localStorage.clear()
  vi.spyOn(api, 'getEvidenceCard').mockResolvedValue({ paper_id: 'p1', status: 'ready', fields: { research_question: { value: 'Does sleep help?', quote: 'does sleep help', page: 4, chunk_id: 'c9', flags: [] }, design: { value: null, quote: null, page: null, chunk_id: null, flags: [] }, sample: { n: null, population: null, quote: null, page: null, chunk_id: null, flags: [] }, findings: [], effect_sizes: [], limitations: [] } } as never)
})
afterEach(() => vi.restoreAllMocks())

describe('EvidencePanel with Guided reading on', () => {
  it('folds the card until every non-back section is ticked, and Show anyway opens it', async () => {
    localStorage.setItem(GUIDED_KEY, 'on')
    reads = ['s1']
    renderPanel()
    expect(document.body.textContent).toContain('Read the paper first (1 section left), or Show anyway.')
    expect(screen.queryByText('Does sleep help?')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show anyway' }))
    expect(await screen.findByText('Does sleep help?')).toBeInTheDocument()
  })

  it('shows no card while the sections are still loading', () => {
    localStorage.setItem(GUIDED_KEY, 'on')
    sectionsPending = true
    renderPanel()
    expect(screen.queryByText('Does sleep help?')).toBeNull()
    expect(document.body.textContent).not.toContain('Read the paper first')
  })

  it('opens the card when the summary note has a check', async () => {
    localStorage.setItem(GUIDED_KEY, 'on')
    summaryChecked = true
    renderPanel()
    expect(await screen.findByText('Does sleep help?')).toBeInTheDocument()
  })
})
