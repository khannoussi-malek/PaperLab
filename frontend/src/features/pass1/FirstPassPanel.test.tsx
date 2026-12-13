// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MarksOut, Paper, PaperMark, Section } from '@/entities'
import { FirstPassPanel } from './FirstPassPanel'

const patch = vi.fn()
const list: { data: MarksOut | undefined } = { data: undefined }
const run = { status: 'idle', host: null, progress: null, problem: null, start: vi.fn(), confirm: vi.fn(), stop: vi.fn() }
vi.mock('@/services/queries/marks', () => ({
  usePaperMarks: () => list,
  usePatchMark: () => ({ mutate: patch }),
}))
vi.mock('./usePaperMarksRun', () => ({ usePaperMarksRun: () => run }))
vi.mock('./useBackgroundRun', () => ({ useBackgroundRun: () => run }))
vi.mock('./useDraftRun', () => ({ useDraftRun: () => run }))
vi.mock('@/services/queries/nuggets', () => ({ useNuggetTouches: () => ({ data: [] }) }))
vi.mock('@/services/queries/fiveCsDraft', () => ({
  useFiveCsDraft: () => ({ data: null }),
  useSaveDraftNote: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false, isError: false, error: null }),
}))
vi.mock('@/services/queries', () => ({
  useRefreshReferences: () => ({ mutate: vi.fn(), isPending: false }),
  useReferences: () => ({ data: undefined }),
}))
vi.mock('@/services/queries/readingPlan', () => ({
  usePlan: () => ({ data: { items: [], has_references: true } }),
  usePatchPlanItem: () => ({ mutate: vi.fn() }),
  useAddQuestion: () => ({ mutate: vi.fn(), error: null, isPending: false }),
  useDeletePlanItem: () => ({ mutate: vi.fn() }),
}))

const QUOTE = 'The model reaches ninety percent accuracy on the benchmark.'
const mark = (over: Partial<PaperMark> = {}): PaperMark => ({
  id: 'm1',
  category: 'claim',
  quote: QUOTE,
  page: 3,
  bbox: [[10, 10, 200, 20]],
  chunk_id: 'c1',
  section_chunk_id: 's1',
  state: 'suggested',
  recoloured: false,
  ...over,
})
const SECTION = { title: '3 Results', role: 'results', first_chunk_id: 's1', chunk_ids: ['s1'], page: 3, source: 'user' } as unknown as Section
const PAPER = { has_pdf: true, status: 'ready' } as Paper

function renderPanel(paper: Paper | undefined = PAPER, marks: PaperMark[] = [mark()], onJump = vi.fn()) {
  list.data = { marks, sections: [{ chunk_id: 's1', cut: false }] }
  return render(<FirstPassPanel paperId="p1" paper={paper} sections={[SECTION]} focusRequest={null} active onJump={onJump} onShowReferences={vi.fn()} />)
}

beforeEach(() => {
  patch.mockReset()
  localStorage.clear()
  run.status = 'idle'
})

describe('FirstPassPanel', () => {
  it('runs the AI marking from an outlined button with a Sparkles icon, never a second primary', () => {
    renderPanel()
    const run = screen.getByRole('button', { name: /^Mark (again|this paper)$/ })
    expect(run).toHaveAttribute('data-variant', 'outline')
    expect(run.querySelector('svg.lucide-sparkles')).not.toBeNull()
  })

  it('lays the four mark colours out two by two, drawn dashed like a suggested mark on the PDF', () => {
    renderPanel()
    expect(screen.getByText('Assumption').parentElement!.className).toContain('grid-cols-2')
    expect(screen.getByText('Assumption').querySelector('span')!.className).toContain('border-dashed')
  })

  it('shows which filter is on, tinted and ringed', () => {
    renderPanel()
    const all = within(screen.getByRole('group', { name: 'Filter' })).getByRole('button', { name: 'All' })
    expect(all).toHaveAttribute('aria-pressed', 'true')
    expect(all.className).toContain('aria-pressed:bg-primary/15')
  })

  it('says a mark is the AI\'s with the Sparkles icon, and Recolour opens with a chevron', () => {
    renderPanel()
    const row = document.querySelector('li[data-mark-id]') as HTMLElement
    expect(within(row).getByText('AI · suggested').querySelector('svg.lucide-sparkles')).not.toBeNull()
    const recolour = within(row).getByRole('button', { name: 'Recolour' })
    expect(recolour.querySelector('svg.lucide-chevron-down')).not.toBeNull()
  })

  it('says why there is nothing to mark yet', () => {
    renderPanel({ has_pdf: false, status: 'ready' } as Paper, [])
    expect(screen.getByText("Marks need the paper's full text.")).toBeTruthy()
  })

  it('keep sends one PATCH for one mark', () => {
    renderPanel()
    fireEvent.click(within(screen.getByRole('listitem')).getByRole('button', { name: 'Keep' }))
    expect(patch).toHaveBeenCalledTimes(1)
    expect(patch).toHaveBeenCalledWith({ markId: 'm1', body: { state: 'kept' } })
  })

  it('folds the extras in reading order: what the paper assumes, the five Cs draft, then the plan for pass 2', () => {
    renderPanel()
    const fold = screen.getByText('More: background, five Cs draft, plan, sections').closest('details')!
    expect(fold.open).toBe(false)
    expect(within(fold).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['What this paper assumes', 'Five Cs draft', 'Your plan for pass 2'])
    expect(screen.getByRole('heading', { name: 'What this paper assumes' })).not.toBeVisible()
  })

  it('keeps the marks in view, and puts the extras it is given in the fold and the footer after it', () => {
    list.data = { marks: [mark()], sections: [{ chunk_id: 's1', cut: false }] }
    render(
      <FirstPassPanel paperId="p1" paper={PAPER} sections={[SECTION]} focusRequest={null} active onJump={vi.fn()} onShowReferences={vi.fn()}
        more={<p>guide</p>} footer={<p>footer</p>} />
    )
    expect(within(screen.getByRole('listitem')).getByRole('button', { name: 'Keep' })).toBeVisible()
    expect(screen.getByText('guide')).not.toBeVisible()
    expect(screen.getByText('footer')).toBeVisible()
  })

  it('has no select-all control', () => {
    renderPanel(PAPER, [mark(), mark({ id: 'm2' })])
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: /select all/i })).toBeNull()
  })

  it('K keeps, D drops and 1 to 4 recolour the focused row', () => {
    renderPanel()
    const row = screen.getByRole('listitem')
    fireEvent.keyDown(row, { key: 'k' })
    expect(patch).toHaveBeenLastCalledWith({ markId: 'm1', body: { state: 'kept' } })
    fireEvent.keyDown(row, { key: 'd' })
    expect(patch).toHaveBeenLastCalledWith({ markId: 'm1', body: { state: 'dropped' } })
    fireEvent.keyDown(row, { key: '2' })
    expect(patch).toHaveBeenLastCalledWith({ markId: 'm1', body: { category: 'claim' } })
    fireEvent.keyDown(row, { key: '1' })
    expect(patch).toHaveBeenLastCalledWith({ markId: 'm1', body: { category: 'question' } })
  })

  it('last mark: keep leaves focus on the list', () => {
    renderPanel()
    const row = screen.getByRole('listitem')
    row.focus()
    fireEvent.keyDown(row, { key: 'k' })
    expect(document.activeElement).toBe(screen.getByLabelText('Marks'))
  })

  it('the layer switch persists to paperlab.marksLayer', () => {
    renderPanel()
    fireEvent.click(screen.getByRole('switch', { name: 'Show marks on the PDF' }))
    expect(localStorage.getItem('paperlab.marksLayer')).toBe('off')
  })

  it('a recoloured mark says so in its provenance line', () => {
    renderPanel(PAPER, [mark({ recoloured: true })])
    expect(screen.getByText('AI · recoloured by you')).toBeTruthy()
  })

  it('focuses a clicked mark once its tab is shown, and again on a second click of the same mark', () => {
    list.data = { marks: [mark()], sections: [{ chunk_id: 's1', cut: false }] }
    const props = { paperId: 'p1', paper: PAPER, sections: [SECTION], onJump: vi.fn() }
    const view = render(<FirstPassPanel {...props} onShowReferences={vi.fn()} focusRequest={{ id: 'm1', nonce: 1 }} active={false} />)
    const row = view.container.querySelector<HTMLElement>('li[data-mark-id="m1"]')!
    expect(document.activeElement).not.toBe(row)

    view.rerender(<FirstPassPanel {...props} onShowReferences={vi.fn()} focusRequest={{ id: 'm1', nonce: 1 }} active />)
    expect(document.activeElement).toBe(row)

    row.blur()
    view.rerender(<FirstPassPanel {...props} onShowReferences={vi.fn()} focusRequest={{ id: 'm1', nonce: 1 }} active />)
    expect(document.activeElement).not.toBe(row) // a re-render alone doesn't steal focus back
    view.rerender(<FirstPassPanel {...props} onShowReferences={vi.fn()} focusRequest={{ id: 'm1', nonce: 2 }} active />)
    expect(document.activeElement).toBe(row)
  })

  it('a clicked mark hidden by the filter shows all marks again, so its row can take focus', () => {
    list.data = { marks: [mark({ state: 'kept' })], sections: [{ chunk_id: 's1', cut: false }] }
    const props = { paperId: 'p1', paper: PAPER, sections: [SECTION], onJump: vi.fn(), active: true }
    const view = render(<FirstPassPanel {...props} onShowReferences={vi.fn()} focusRequest={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'To check' }))
    expect(view.container.querySelector('li[data-mark-id="m1"]')).toBeNull()

    view.rerender(<FirstPassPanel {...props} onShowReferences={vi.fn()} focusRequest={{ id: 'm1', nonce: 1 }} />)
    expect(document.activeElement).toBe(view.container.querySelector('li[data-mark-id="m1"]'))
  })
})
