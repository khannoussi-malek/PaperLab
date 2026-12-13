// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Paper, QuizOut, Section } from '@/entities'
import { api } from '@/services/api'
import { QuizPanel } from './QuizPanel'

const setRead = vi.fn()
const save = vi.fn()
const saveError: { current: Error | null } = { current: null }
const reads = { data: [] as string[] }
const quiz: { data: QuizOut | undefined; error: null; refetch: () => void } = { data: undefined, error: null, refetch: () => {} }
vi.mock('@/services/queries/quiz', () => ({
  useQuiz: () => quiz,
  useSectionReads: () => reads,
  useSetSectionRead: () => ({ mutate: setRead }),
  useSaveQuizNote: () => ({ mutate: save, isPending: false, error: saveError.current }),
  useInvalidateQuiz: () => () => {},
}))
vi.mock('@/services/queries', () => ({
  useChatModels: () => ({ data: [{ id: 'm1', is_default: true }] }),
}))
vi.mock('@/services/queries/readingPlan', () => ({
  usePlan: () => ({ data: { items: [], has_references: true } }),
  usePatchPlanItem: () => ({ mutate: vi.fn() }),
}))

const section = (over: Partial<Section>): Section => ({
  title: '3.2 Attention',
  role: 'method',
  source: 'user',
  chunk_ids: ['c1', 'c2'],
  first_chunk_id: 'c1',
  page: 3,
  preview: '',
  ...over,
} as Section)
const sections = [section({}), section({ title: null, role: 'intro', first_chunk_id: 'c0', chunk_ids: ['c0'], page: 1 }), section({ title: 'References', role: 'back', first_chunk_id: 'c9', chunk_ids: ['c9'], page: 9 })]
const paper = { status: 'ready' } as Paper
const round = {
  id: 'r1',
  step: 'evidence' as const,
  question: 'What do they compare dot-product attention against?',
  answer: 'Additive attention?',
  answered_at: '2026-12-07T10:00:00Z',
  check: {
    lines: [{ verdict: 'missed' as const, text: 'why their size matters', quote: 'pushing the softmax into regions', chunk_id: 'k4', page: 4 }],
    dropped: 0,
    model: 'm1',
    created_at: '2026-12-07T10:00:00Z',
  },
  saved: false,
  skipped: false,
  cut: false,
}

function renderPanel(props: Partial<Parameters<typeof QuizPanel>[0]> = {}) {
  const onJumpToChunk = vi.fn()
  const onAskYourOwn = vi.fn()
  render(
    <QuizPanel paperId="p1" hasPdf paper={paper} reader={{ sections }} onJumpToChunk={onJumpToChunk} onAskYourOwn={onAskYourOwn} onShowReferences={vi.fn()} {...props} />,
  )
  return { onJumpToChunk, onAskYourOwn }
}

beforeEach(() => {
  setRead.mockReset()
  save.mockReset()
  saveError.current = null
  reads.data = []
  quiz.data = undefined
  vi.restoreAllMocks()
})

describe('QuizPanel', () => {
  it('puts what it is given in a closed fold, and the footer last', () => {
    renderPanel({ more: <p>guide</p>, footer: <p>footer</p> })
    expect(screen.getByText('More: compare with your papers, guide').closest('details')!.open).toBe(false)
    expect(screen.getByText('guide')).not.toBeVisible()
    expect(screen.getByRole('complementary', { name: 'Quiz' }).lastElementChild?.textContent).toBe('footer')
  })


  it('the Guided reading switch stores its setting', () => {
    localStorage.clear()
    renderPanel()
    fireEvent.click(screen.getByRole('switch', { name: 'Guided reading' }))
    expect(localStorage.getItem('paperlab.guidedReading')).toBe('on')
  })

  it('lists every section but back matter, with the header line', () => {
    renderPanel()
    expect(screen.getByText("Read a section in the PDF, then tick it. I'll ask you about it.")).toBeTruthy()
    expect(screen.getByText('3.2 Attention')).toBeTruthy()
    expect(screen.getByText('Before the first heading')).toBeTruthy()
    expect(screen.queryByText('References')).toBeNull()
  })

  it('an unticked section has no Quiz button and says to tick it', () => {
    renderPanel()
    expect(screen.queryByText('Read it in the PDF, then tick it.')).toBeNull() // said once, at the top
    expect(screen.queryByRole('button', { name: 'Quiz me' })).toBeNull()
  })

  it('ticking a section sets its read mark', () => {
    renderPanel()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Read 3.2 Attention' }))
    expect(setRead).toHaveBeenCalledWith({ chunkId: 'c1', read: true })
  })

  it('Quiz me is disabled while a question streams', async () => {
    reads.data = ['c1']
    vi.spyOn(api, 'askQuiz').mockReturnValue(new Promise(() => {}))
    renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Quiz me' }))
    expect((await screen.findByRole('button', { name: 'Quiz me' })).hasAttribute('disabled')).toBe(true)
  })

  it('a checked round shows the Missed quote and its page, which jumps to the chunk', () => {
    reads.data = ['c1']
    quiz.data = { sections: [{ chunk_id: 'c1', rounds: [round] }] }
    const { onJumpToChunk } = renderPanel()
    expect(screen.getByText('✗ Missed: why their size matters')).toBeTruthy()
    expect(screen.getByText(/pushing the softmax into regions/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Go to page 4' }))
    expect(onJumpToChunk).toHaveBeenCalledWith('k4')
  })

  it('shows no score, count of correct answers, or percentage', () => {
    reads.data = ['c1']
    quiz.data = { sections: [{ chunk_id: 'c1', rounds: [round] }] }
    const { container } = render(<QuizPanel paperId="p1" hasPdf paper={paper} reader={{ sections }} onJumpToChunk={() => {}} onAskYourOwn={() => {}} onShowReferences={() => {}} />)
    expect(container.textContent).not.toMatch(/\d+\s*\/\s*\d+|score|correct|%/i)
  })

  it('a ticked section with no question yet offers nothing to save', () => {
    reads.data = [sections[0].first_chunk_id]
    renderPanel()
    expect(screen.getByRole('button', { name: 'Quiz me' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save Q&A to notes' })).toBeNull()
  })

  it('Save Q&A to notes is disabled when every answered round is saved', () => {
    reads.data = ['c1']
    quiz.data = { sections: [{ chunk_id: 'c1', rounds: [{ ...round, saved: true }] }] }
    renderPanel()
    const sectionItem = screen.getByRole('checkbox', { name: 'Read 3.2 Attention' }).closest('li')!
    expect(within(sectionItem).getByRole('button', { name: 'Save Q&A to notes' }).hasAttribute('disabled')).toBe(true)
  })

  it('a finished check leaves only the saved lines, not the streamed ones as well', async () => {
    reads.data = ['c1']
    const open = { ...round, answer: null, answered_at: null, check: null }
    quiz.data = { sections: [{ chunk_id: 'c1', rounds: [open] }] }
    const body = [['token', { text: 'Missed: streamed line' }], ['done', { output_id: 'o1' }]]
      .map(([event, data]) => `event: ${event as string}\ndata: ${JSON.stringify(data)}\n\n`)
      .join('')
    vi.spyOn(api, 'answerQuiz').mockResolvedValue(new Response(body, { headers: { 'content-type': 'text/event-stream' } }))
    renderPanel()
    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: 'Additive attention' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check' }))
    await screen.findByRole('button', { name: 'Next question' })
    await vi.waitFor(() => expect(screen.queryByText('Missed: streamed line')).toBeNull())
  })

  it('Check again is offered only when a check did not finish (a checked round cannot be checked twice)', () => {
    reads.data = ['c1']
    quiz.data = { sections: [{ chunk_id: 'c1', rounds: [round, { ...round, id: 'r2', check: null }] }] }
    renderPanel()
    expect(screen.getAllByRole('button', { name: 'Check again' })).toHaveLength(1)
  })

  it('a refused save shows its message', () => {
    saveError.current = new Error('Nothing to save yet.')
    reads.data = ['c1']
    renderPanel()
    expect(screen.getByRole('alert').textContent).toBe('Nothing to save yet.')
  })
})
