// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ChatSource, Paper } from '@/entities'
import { PaperMergedError } from '@/services/api'
import { ReaderPage } from '@/pages/ReaderPage'

type NotesProps = {
  draft: { quotedText: string } | null
  onSaveDraft: (body: string, kind?: string | null) => Promise<boolean>
  onSavePaperNote: (body: string, kind?: string | null) => Promise<boolean>
  wholePaperDraft: { kind: string | null } | null
  onNewPaperNote: () => void
  onPaperNoteDirty?: (dirty: boolean) => void
}
const state = vi.hoisted(() => ({
  paper: undefined as Paper | undefined,
  paperError: null as Error | null,
  onCite: null as null | ((s: ChatSource) => void),
  notes: null as null | NotesProps,
  create: vi.fn(),
  reading: null as null | { onWriteNote?: (kind: string) => void; onOpenNote?: (id: string) => void },
}))
const getDocument = vi.hoisted(() => vi.fn(() => ({ promise: new Promise(() => {}), destroy: vi.fn() })))
vi.mock('@/pages/reader/readerBack', () => ({ useReaderBack: () => ({ href: '#/', label: 'Library' }) }))
vi.mock('@/features/reader/pdfjs', () => ({ getDocument, pdfWorker: null }))
vi.mock('@/services/queries', () => {
  const idle = { data: undefined, error: null }
  return {
    usePaper: () => ({ data: state.paper, error: state.paperError, isError: state.paperError !== null }),
    useNotes: () => ({ data: [], error: null }),
    useNoteMutations: () => ({ create: { mutateAsync: state.create }, update: {}, remove: {} }),
    useChunksOnPage: () => idle,
    usePaperDatasets: () => ({ data: [] }),
    useDataset: () => idle,
    useReferences: () => idle,
  }
})
// The side panel's tabs and the toolbar's menus have their own tests; here they only need to mount.
vi.mock('@/features/chat/ChatPanel', () => ({
  ChatPanel: ({ onCite }: { onCite: (s: ChatSource) => void }) => {
    state.onCite = onCite
    return null
  },
}))
vi.mock('@/features/notes/NotesPanel', () => ({
  NotesPanel: (props: NotesProps) => {
    state.notes = props
    return null
  },
}))
vi.mock('@/features/datasets/DataPanel', () => ({ DataPanel: () => null }))
vi.mock('@/services/queries/lenses', () => ({
  usePaperSections: () => ({ data: undefined }),
  usePaperChunks: () => ({ data: undefined }),
}))
vi.mock('@/features/lenses/LensPanel', () => ({ LensPanel: () => null }))
vi.mock('@/features/quiz/QuizPanel', () => ({ QuizPanel: () => null }))
// Renders only its footer: the pass's self check, where Write it lives.
vi.mock('@/features/pass1/FirstPassPanel', () => ({ FirstPassPanel: ({ footer }: { footer?: React.ReactNode }) => footer ?? null }))
vi.mock('@/features/pass3/ThirdPassPanel', () => ({ ThirdPassPanel: () => null }))
vi.mock('@/services/queries/marks', () => ({ usePaperMarks: () => ({ data: undefined }) }))
vi.mock('@/features/discovery/SimilarTab', () => ({ SimilarTab: () => null }))
vi.mock('@/features/references/ReferencesTab', () => ({ ReferencesTab: () => null }))
vi.mock('@/features/evidence/EvidencePanel', () => ({ EvidencePanel: () => null }))
vi.mock('@/features/library/GetPdfActions', () => ({ GetPdfActions: () => null }))
vi.mock('@/features/reader/PaperTagMenu', () => ({ PaperTagMenu: () => null }))
vi.mock('@/features/reader/ReadingContextBanner', () => ({ ReadingContextBanner: () => null }))
// The self check's Write it sits at the end of passes 1 and 2 in the Read tab.
vi.mock('@/features/triage/PassFooter', () => ({
  PassFooter: (props: NonNullable<typeof state.reading>) => {
    state.reading = props
    return null
  },
}))
vi.mock('@/features/reader/PaperDetailsDialog', () => ({ PaperDetailsDialog: () => null }))
vi.mock('@/components/mode-toggle', () => ({ ModeToggle: () => null }))
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })

const ID = '6f1c2a40-1111-4a8e-9c4e-000000000001'
const paper = (over: Partial<Paper>) =>
  ({
    id: ID, title: 'Sleep and memory', authors: ['Ada Lee', 'Bo Chen'], year: 2020, venue: 'Sleep Journal',
    doi: '10.1/sleep', abstract: 'Sleep helps memory consolidation.', has_pdf: false, details_source: 'zotero', field_sources: {},
    status: 'ready', evidence_access: 'abstract', source_type: null, peer_reviewed: 'unknown', is_retracted: false,
    published_doi: null, ...over,
  }) as Paper

beforeEach(() => {
  getDocument.mockClear()
  state.paperError = null
  state.create.mockReset().mockResolvedValue({})
})
afterEach(() => { window.location.hash = '' })

test('a paper without a PDF never asks for its file and shows its details where the pages go', () => {
  state.paper = paper({})
  render(<ReaderPage paperId={ID} tab="notes" target={null} />)
  expect(getDocument).not.toHaveBeenCalled()
  const details = screen.getByRole('region', { name: 'Paper details' })
  expect(details).toHaveTextContent('Sleep and memory')
  expect(details).toHaveTextContent('No PDF yet')
  expect(screen.getByText('Details from Zotero import')).toBeInTheDocument()
  expect(details).toHaveTextContent('Ada Lee, Bo Chen')
  expect(details).toHaveTextContent('2020 · Sleep Journal')
  expect(screen.getByRole('link', { name: 'doi:10.1/sleep' })).toHaveAttribute('href', 'https://doi.org/10.1%2Fsleep')
  expect(screen.getByText('Sleep helps memory consolidation.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull()
  expect(screen.queryByRole('button', { name: /Capture table/ })).toBeNull()
  expect(screen.getByRole('tab', { name: 'Notes' })).toBeInTheDocument()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a chat link to its abstract (page 0) is dropped from the address instead of waiting on a page', () => {
  state.paper = paper({})
  window.location.hash = `#/papers/${ID}?chunk=6f1c2a40-2222-4a8e-9c4e-000000000002&page=0`
  render(<ReaderPage paperId={ID} tab="notes" target={null} />)
  expect(window.location.hash).toBe(`#/papers/${ID}`)
})

test('a chat citation of the abstract brings the abstract into view', () => {
  state.paper = paper({})
  const scrolled = vi.fn()
  Element.prototype.scrollIntoView = scrolled
  render(<ReaderPage paperId={ID} tab="chat" target={null} />)
  state.onCite!({ label: 'C1', chunk_id: 'c', paper_id: ID, page: 0, section: 'Abstract', bbox: [], from_abstract: true, replaced: false })
  expect(scrolled).toHaveBeenCalled()
  expect(scrolled.mock.contexts[0]).toBe(screen.getByText('Sleep helps memory consolidation.'))
})

test('a replaced citation in the paper chat brings its page to the top, not the abstract or the paper top', () => {
  state.paper = paper({ has_pdf: true, evidence_access: 'full_text' })
  const page = document.createElement('div')
  page.dataset.page = '3'
  document.body.appendChild(page)
  const scrolled = vi.fn()
  page.scrollIntoView = scrolled
  render(<ReaderPage paperId={ID} tab="chat" target={null} />)
  state.onCite!({ label: 'C1', chunk_id: null, paper_id: ID, page: 3, section: null, bbox: null, from_abstract: false, replaced: true })
  expect(scrolled).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
  page.remove()
})

test('a paper with a PDF still opens it, with zoom', () => {
  state.paper = paper({ has_pdf: true, evidence_access: 'full_text' })
  render(<ReaderPage paperId={ID} tab="notes" target={null} />)
  expect(getDocument).toHaveBeenCalledWith({ url: `/api/papers/${ID}/file`, worker: null })
  expect(screen.queryByRole('region', { name: 'Paper details' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Zoom in' })).toBeInTheDocument()
})

test('text selected in the abstract becomes the draft, and saving it sends the paper and that exact quote', async () => {
  state.paper = paper({})
  render(<ReaderPage paperId={ID} tab="notes" target={null} />)
  const abstract = screen.getByText('Sleep helps memory consolidation.')
  const range = document.createRange()
  range.setStart(abstract.firstChild!, 0)
  range.setEnd(abstract.firstChild!, 'Sleep helps memory'.length)
  window.getSelection()!.removeAllRanges()
  window.getSelection()!.addRange(range)
  fireEvent.mouseUp(abstract)
  await waitFor(() => expect(state.notes!.draft?.quotedText).toBe('Sleep helps memory'))
  await act(() => state.notes!.onSaveDraft('Key claim.'))
  expect(state.create).toHaveBeenCalledWith({ body: 'Key claim.', color: expect.any(String), paper_id: ID, quote: 'Sleep helps memory' })
})

test('a plain note on a paper without a PDF is saved linked to it, with no anchor', async () => {
  state.paper = paper({})
  render(<ReaderPage paperId={ID} tab="notes" target={null} />)
  await act(() => state.notes!.onSavePaperNote('Read later.', null))
  expect(state.create).toHaveBeenCalledWith({ body: 'Read later.', color: expect.any(String), paper_id: ID })
})

test('when the paper details fail to load, the PDF is still asked for', () => {
  state.paper = undefined
  state.paperError = new Error('Server error')
  render(<ReaderPage paperId={ID} tab="notes" target={null} />)
  expect(getDocument).toHaveBeenCalledWith({ url: `/api/papers/${ID}/file`, worker: null })
})

test('a merged paper opens the paper it was merged into', () => {
  const KEPT = '6f1c2a40-1111-4a8e-9c4e-000000000009'
  state.paper = undefined
  state.paperError = new PaperMergedError('paper_merged', KEPT)
  window.location.hash = `#/papers/${ID}`
  render(<ReaderPage paperId={ID} tab="notes" target={null} />)
  expect(window.location.hash).toBe(`#/papers/${KEPT}`)
  expect(getDocument).not.toHaveBeenCalled()
})

test('a merged paper keeps the tab and the target: its chunks and notes are the kept paper\'s now', () => {
  const KEPT = '6f1c2a40-1111-4a8e-9c4e-000000000009'
  const query = 'tab=chat&chunk=6f1c2a40-2222-4a8e-9c4e-000000000002&page=3'
  state.paper = undefined
  state.paperError = new PaperMergedError('paper_merged', KEPT)
  window.location.hash = `#/papers/${ID}?${query}`
  render(<ReaderPage paperId={ID} tab="chat" target={{ kind: 'chunk', id: '6f1c2a40-2222-4a8e-9c4e-000000000002', page: 3 }} />)
  expect(window.location.hash).toBe(`#/papers/${KEPT}?${query}`)
})

function selectAbstract() {
  const abstract = screen.getByText('Sleep helps memory consolidation.')
  const range = document.createRange()
  range.setStart(abstract.firstChild!, 0)
  range.setEnd(abstract.firstChild!, 'Sleep helps memory'.length)
  window.getSelection()!.removeAllRanges()
  window.getSelection()!.addRange(range)
  fireEvent.mouseUp(abstract)
}

test('a new selection replaces the whole-paper composer', async () => {
  state.paper = paper({})
  render(<ReaderPage paperId={ID} tab="notes" target={null} />)
  act(() => state.notes!.onNewPaperNote())
  expect(state.notes!.wholePaperDraft).toEqual({ kind: null })
  selectAbstract()
  await waitFor(() => expect(state.notes!.draft?.quotedText).toBe('Sleep helps memory'))
  expect(state.notes!.wholePaperDraft).toBeNull()
})

test('a selection leaves a composer with typed text alone, and says to save or cancel first', async () => {
  state.paper = paper({})
  render(<ReaderPage paperId={ID} tab="notes" target={null} />)
  act(() => state.notes!.onNewPaperNote())
  act(() => state.notes!.onPaperNoteDirty!(true))
  selectAbstract()
  expect(await screen.findByText('Save or cancel the note you are writing first.')).toBeInTheDocument()
  expect(state.notes!.draft).toBeNull()
  expect(state.notes!.wholePaperDraft).toEqual({ kind: null })
  act(() => state.notes!.onPaperNoteDirty!(false)) // saved or cancelled: the line goes, and a selection works again
  expect(screen.queryByText('Save or cancel the note you are writing first.')).toBeNull()
  selectAbstract()
  await waitFor(() => expect(state.notes!.draft?.quotedText).toBe('Sleep helps memory'))
})

test('New note replaces a selection draft, and a kind is posted when picked', async () => {
  state.paper = paper({})
  render(<ReaderPage paperId={ID} tab="notes" target={null} />)
  selectAbstract()
  await waitFor(() => expect(state.notes!.draft).not.toBeNull())
  act(() => state.notes!.onNewPaperNote())
  expect(state.notes!.draft).toBeNull()
  expect(state.notes!.wholePaperDraft).toEqual({ kind: null })
  await act(() => state.notes!.onSavePaperNote('Mine.', 'summary'))
  expect(state.create).toHaveBeenCalledWith({ body: 'Mine.', color: expect.any(String), paper_id: ID, kind: 'summary' })
})

test('Write it opens the Notes tab composer with that kind', () => {
  state.paper = paper({ has_pdf: true })
  render(<ReaderPage paperId={ID} tab="chat" target={null} />)
  act(() => state.reading!.onWriteNote!('summary'))
  expect(state.notes!.wholePaperDraft).toEqual({ kind: 'summary' })
  expect(window.location.hash).toBe(`#/papers/${ID}`)
})

test('a note saved from a Write it composer closes it, with or without a PDF', async () => {
  for (const has_pdf of [true, false]) {
    state.paper = paper({ has_pdf })
    const { unmount } = render(<ReaderPage paperId={ID} tab="notes" target={null} />)
    act(() => state.reading!.onWriteNote!('summary'))
    expect(state.notes!.wholePaperDraft).toEqual({ kind: 'summary' })
    await act(() => state.notes!.onSavePaperNote('Mine.', 'summary'))
    expect(state.notes!.wholePaperDraft).toBeNull()
    unmount()
  }
})

test("a phone's side panel opens from the toolbar or a tab change, and closes back to the paper, staying mounted", () => {
  state.paper = paper({ has_pdf: true, evidence_access: 'full_text' })
  render(<ReaderPage paperId={ID} tab="notes" target={null} />)
  const layer = () => document.querySelector('[data-open]') as HTMLElement
  expect(layer()).toHaveAttribute('data-open', 'false')
  fireEvent.click(screen.getByRole('button', { name: 'Notes, chat and more' }))
  expect(layer()).toHaveAttribute('data-open', 'true')
  fireEvent.click(screen.getByRole('button', { name: '← Paper' }))
  expect(layer()).toHaveAttribute('data-open', 'false')
  expect(layer().querySelector('.reader-panel')).not.toBeNull() // hidden, not unmounted
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Chat' }))
  expect(window.location.hash).toBe(`#/papers/${ID}?tab=chat`)
  expect(layer()).toHaveAttribute('data-open', 'true')
})
