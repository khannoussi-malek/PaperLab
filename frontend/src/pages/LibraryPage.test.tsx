// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { api } from '@/services/api'
import { LibraryPage } from '@/pages/LibraryPage'

const state = vi.hoisted(() => ({ papers: [] as { id: string; title: string }[] }))
vi.mock('@/services/queries', async (importOriginal) => ({
  // the real one: the selection bar's export goes through it to api.exportSelection, which the tests stub
  useExportSelection: (await importOriginal<typeof import('@/services/queries')>()).useExportSelection,
  usePapers: () => ({ data: state.papers, isError: false }),
  useUploadPapers: () => ({ isPending: false, error: null, mutate: vi.fn() }),
  useEmbeddingStatus: () => ({ data: undefined }),
  useManuscripts: () => ({ data: undefined }),
  useNovelty: () => ({ data: undefined, error: null, isPending: false, mutate: vi.fn(), reset: vi.fn() }),
}))
vi.mock('@/layout/AppShell', () => ({ AppShell: ({ actions, children }: { actions?: React.ReactNode; children: React.ReactNode }) => <main>{actions}{children}</main> }))
vi.mock('@/features/library/FoundPdfsNotice', () => ({ FoundPdfsNotice: () => null }))
vi.mock('@/features/discovery/FindPapersButton', () => ({ FindPapersButton: () => null }))
type Selection = { selected: ReadonlySet<string>; onToggle: (id: string) => void }
// The real list pulls in pdfjs, which needs a worker: a checkbox per paper stands in for its rows.
vi.mock('@/features/library/PaperList', () => ({
  PaperList: ({ papers, selection, view, controls }: {
    papers: { id: string; title: string }[]; selection?: Selection; view?: string; controls?: React.ReactNode
  }) => (<>
    {controls}
    <ul data-view={view}>
      {papers.map((p) => (
        <li key={p.id}>
          {selection && <input type="checkbox" aria-label={`Select ${p.title}`} checked={selection.selected.has(p.id)}
            onChange={() => selection.onToggle(p.id)} />}
        </li>
      ))}
    </ul>
  </>),
}))
vi.mock('@/features/graph/viewModel', () => ({ hasWebGL: () => false }))
vi.stubGlobal('matchMedia', () => ({ matches: false }))
afterEach(() => {
  localStorage.clear()
  state.papers = []
  vi.restoreAllMocks()
})

test('the empty Library still says what to do, with the icon as the fallback when 3D cannot run', () => {
  render(<LibraryPage />)
  expect(screen.getByText('No papers yet. Use Add papers to upload a PDF or find one by DOI.')).toBeInTheDocument()
  expect(document.querySelector('svg.lucide-file-text')).not.toBeNull()
  expect(document.querySelector('canvas')).toBeNull()
})

test('ticked papers get a selection bar that exports just them, with no workspace, and Clear empties it', async () => {
  state.papers = [{ id: 'a', title: 'Alpha' }, { id: 'b', title: 'Beta' }, { id: 'c', title: 'Gamma' }]
  const spy = vi.spyOn(api, 'exportSelection').mockResolvedValue({ blob: new Blob(['x']), filename: 'citations.bib' })
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  render(<QueryClientProvider client={new QueryClient()}><LibraryPage /></QueryClientProvider>)
  expect(screen.queryByRole('button', { name: 'Export selected…' })).toBeNull()
  fireEvent.click(screen.getByLabelText('Select Alpha'))
  fireEvent.click(screen.getByLabelText('Select Gamma'))
  expect(screen.getByRole('status').textContent).toBe('2 selected')
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Export selected…' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'BibTeX' }))
  await waitFor(() => expect(spy).toHaveBeenCalledWith(['a', 'c'], 'bibtex', undefined))
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  expect(screen.queryByText('2 selected')).toBeNull()
})

test('the List | Deck switch defaults to list, remembers deck, and the deck offers no selection', () => {
  state.papers = [{ id: 'a', title: 'Alpha' }]
  const { unmount } = render(<QueryClientProvider client={new QueryClient()}><LibraryPage /></QueryClientProvider>)
  const view = () => document.querySelector('ul')?.getAttribute('data-view')
  expect(view()).toBe('list')
  expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByLabelText('Select Alpha'))
  expect(screen.getByRole('status').textContent).toBe('1 selected')
  fireEvent.click(screen.getByRole('button', { name: 'Deck' }))
  expect(view()).toBe('deck')
  expect(screen.queryByLabelText('Select Alpha')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Export selected…' })).toBeNull()
  expect(localStorage.getItem('paperlab-library-view')).toBe('deck')
  fireEvent.click(screen.getByRole('button', { name: 'List' }))
  expect(screen.getByRole('status').textContent).toBe('1 selected') // the pick survives the round trip
  fireEvent.click(screen.getByRole('button', { name: 'Deck' }))
  unmount()
  render(<QueryClientProvider client={new QueryClient()}><LibraryPage /></QueryClientProvider>)
  expect(view()).toBe('deck')
})

test('Check an idea opens the novelty check in a dialog', () => {
  render(<QueryClientProvider client={new QueryClient()}><LibraryPage /></QueryClientProvider>)
  expect(screen.queryByLabelText('Paste an idea or an abstract')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Check an idea' }))
  const dialog = screen.getByRole('dialog', { name: 'Check an idea' })
  const box = within(dialog).getByLabelText('Paste an idea or an abstract')
  expect(box).toHaveClass('min-h-40')
  // Said once, as the box's label: the dialog's subtitle doesn't repeat it.
  expect(within(dialog).getAllByText(/Paste an idea or an abstract/)).toHaveLength(1)
})

test('one Add papers button stands for every way in', () => {
  render(<QueryClientProvider client={new QueryClient()}><LibraryPage /></QueryClientProvider>)
  expect(screen.getByRole('button', { name: 'Add papers' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Upload PDFs' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Import from Zotero' })).toBeNull()
})
