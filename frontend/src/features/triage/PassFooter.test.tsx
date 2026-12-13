// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PASSES, type Pass } from '@/entities/passes'
import type { Paper, TriageEvent } from '@/entities'
import { api } from '@/services/api'
import { PassFooter } from './PassFooter'
import { PassGuide } from './PassGuide'
import { ReadingChip } from './ReadingChip'

const paper = { id: 'p1', title: 'T', reading_pass: 0, triage: null } as unknown as Paper
const row = (id: string, over: Partial<TriageEvent>): TriageEvent =>
  ({ id, paper_id: 'p1', source: 'reader', pile: null, before_triage: null, after_triage: null, before_pass: 0, after_pass: 0,
    reason: null, pdf_opened: false, pdf_ms: null, created_at: new Date(2026, 9, 29, 10, 0).toISOString(), ...over }) as TriageEvent
const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>)
const footer = (over: Partial<Paper> = {}, pass: Pass = PASSES[0], props: Record<string, unknown> = {}) =>
  wrap(<PassFooter paper={{ ...paper, ...over } as Paper} pass={pass} onWriteNote={() => {}} onOpenNote={() => {}} {...props} />)

beforeEach(() => {
  vi.spyOn(api, 'triageEvents').mockResolvedValue([])
  vi.spyOn(api, 'listNotes').mockResolvedValue([])
  vi.spyOn(api, 'listChecks').mockResolvedValue([])
})
afterEach(() => vi.restoreAllMocks())

it('marks the pass done, and only the reader sets it', async () => {
  const put = vi.spyOn(api, 'setReading').mockResolvedValue({ ...paper, reading_pass: 2 } as Paper)
  footer({ reading_pass: 1 }, PASSES[1])
  fireEvent.click(screen.getByRole('button', { name: 'Mark pass 2 done' }))
  await waitFor(() => expect(put).toHaveBeenCalledWith('p1', { reading_pass: 2 }, undefined))
  expect(screen.getByText('Only you set this. PaperLab never marks a pass for you.')).toBeInTheDocument()
})

it('Undo on the pass just done sets the one before', async () => {
  const put = vi.spyOn(api, 'setReading').mockResolvedValue({ ...paper, reading_pass: 1 } as Paper)
  footer({ reading_pass: 2 }, PASSES[1])
  expect(screen.getByText('Pass 2 done ✓')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(() => expect(put).toHaveBeenCalledWith('p1', { reading_pass: 1 }, undefined))
})

it('a pass below the reader’s level shows done with no Undo', () => {
  footer({ reading_pass: 3 }, PASSES[1])
  expect(screen.getByText('Pass 2 done ✓')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  expect(screen.queryByRole('button', { name: /Mark pass/ })).toBeNull()
})

it('the decision is on pass 1 only; pressing the pressed one clears it', async () => {
  const put = vi.spyOn(api, 'setReading').mockResolvedValue({ ...paper, triage: 'keep' } as Paper)
  footer({ triage: 'keep' })
  const keep = screen.getByRole('button', { name: 'Keep' })
  expect(keep).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(keep)
  await waitFor(() => expect(put).toHaveBeenCalledWith('p1', { triage: null }, undefined))
  fireEvent.click(screen.getByRole('button', { name: 'Later' }))
  await waitFor(() => expect(put).toHaveBeenCalledWith('p1', { triage: 'later' }, undefined))
})

it('no decision on later passes', () => {
  footer({}, PASSES[2])
  expect(screen.queryByRole('group', { name: 'Decision' })).toBeNull()
})

it('shows the pass’s self check and passes the kind to write', async () => {
  const onWriteNote = vi.fn()
  footer({}, PASSES[0], { onWriteNote })
  fireEvent.click(await screen.findByRole('button', { name: 'Write it' }))
  expect(onWriteNote).toHaveBeenCalledWith('five_cs')
})

it('pass 3 starts with its self check, so its end has none', async () => {
  footer({}, PASSES[2])
  await waitFor(() => expect(screen.getByRole('button', { name: 'Mark pass 3 done' })).toBeEnabled())
  expect(screen.queryByText(/Your reconstruction/)).toBeNull()
})

it('fetches the history only once its fold opens, and refetches after a decision', async () => {
  const stored: TriageEvent[] = []
  const events = vi.spyOn(api, 'triageEvents').mockImplementation(async () => [...stored])
  vi.spyOn(api, 'setReading').mockImplementation(async () => {
    stored.push(row('e1', { after_triage: 'later' }))
    return { ...paper, triage: 'later' } as Paper
  })
  footer()
  expect(events).not.toHaveBeenCalled()
  const history = screen.getByText('History').closest('details')!
  history.open = true
  fireEvent(history, new Event('toggle'))
  expect(await screen.findByText('No changes recorded yet.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Later' }))
  expect(await screen.findByText(/Undecided → Later · from the reader/)).toBeInTheDocument()
})

it('the guide lists the pass’s steps, and pass 1’s five Cs', () => {
  wrap(<PassGuide pass={PASSES[0]} onOpenReferences={() => {}} />)
  expect(screen.getByText(PASSES[0].steps[0])).toBeInTheDocument()
  expect(screen.getByText(PASSES[0].fiveCs![0])).toBeInTheDocument()
})

it('the reading chip says where the reader is, and opens Read', () => {
  const onOpen = vi.fn()
  const { rerender } = wrap(<ReadingChip paper={paper} onOpen={onOpen} />)
  fireEvent.click(screen.getByRole('button', { name: 'Reading: Not started' }))
  expect(onOpen).toHaveBeenCalled()
  rerender(
    <QueryClientProvider client={new QueryClient()}>
      <ReadingChip paper={{ ...paper, reading_pass: 1, triage: 'keep' } as Paper} onOpen={onOpen} />
    </QueryClientProvider>
  )
  expect(screen.getByRole('button', { name: 'Reading: Pass 1 · Keep' })).toBeInTheDocument()
})

it('pass 1 reads top to bottom: self check, then the decision, then Mark done last', async () => {
  footer()
  const write = await screen.findByRole('button', { name: 'Write it' })
  const decision = screen.getByRole('group', { name: 'Decision' })
  const done = screen.getByRole('button', { name: 'Mark pass 1 done' })
  expect(write.compareDocumentPosition(decision) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(decision.compareDocumentPosition(done) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(write).toHaveAttribute('data-variant', 'outline')
})

it('the decision looks like buttons, and the chosen one carries a check mark, not just a colour', () => {
  footer({ triage: 'later' })
  const buttons = screen.getAllByRole('button', { name: /^(Keep|Later|Drop)$/ })
  expect(buttons.map((b) => b.getAttribute('data-variant'))).toEqual(['outline', 'outline', 'outline'])
  expect(screen.getByRole('button', { name: 'Later' }).querySelector('svg')).not.toBeNull()
  expect(screen.getByRole('button', { name: 'Keep' }).querySelector('svg')).toBeNull()
  // the chosen side is tinted and ringed as well, so it stands out on glass in both themes
  expect(screen.getByRole('button', { name: 'Later' }).className).toMatch(/aria-pressed:bg-primary\/15.*aria-pressed:ring-1/)
})

it('the reading chip shows the word Reading to sighted readers too', () => {
  wrap(<ReadingChip paper={paper} onOpen={() => {}} />)
  expect(screen.getByRole('button', { name: 'Reading: Not started' })).toHaveTextContent('Reading: Not started')
})
