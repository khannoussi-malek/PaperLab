// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Paper, Plan, PlanItem } from '@/entities'
import { ApiError } from '@/services/api'
import { BackgroundSection } from './BackgroundSection'
import { PlanSection } from './PlanSection'

const patch = vi.fn()
const remove = vi.fn()
const addQuestion = { mutate: vi.fn(), error: null as Error | null, isPending: false }
const refresh = vi.fn()
const refreshState = { isPending: false, error: null as Error | null }
const refs: { data: { state: string; rows: unknown[] } | undefined } = { data: undefined }
const planData: { data: Plan | undefined } = { data: undefined }
const run = { status: 'idle', host: null, problem: null, start: vi.fn(), confirm: vi.fn(), stop: vi.fn() }

vi.mock('@/services/queries/readingPlan', () => ({
  usePlan: () => planData,
  usePatchPlanItem: () => ({ mutate: patch }),
  useAddQuestion: () => addQuestion,
  useDeletePlanItem: () => ({ mutate: remove }),
}))
vi.mock('@/services/queries', () => ({
  useRefreshReferences: () => ({ mutate: refresh, ...refreshState }),
  useReferences: () => refs,
}))
vi.mock('./useBackgroundRun', () => ({ useBackgroundRun: () => run }))

const PAPER = { has_pdf: true, status: 'ready' } as Paper
const base = { paper_id: 'p1', provenance: 'llm', done: false, created_at: '2026-12-08T10:00:00Z' } as const
const concept = (over: Partial<PlanItem> = {}): PlanItem => ({
  ...base,
  id: 'b1',
  kind: 'background',
  text: 'Transformers',
  state: 'kept',
  mark: null,
  ref: { id: 'r1', title: 'Attention Is All You Need', year: 2017, first_author: 'Ashish Vaswani', library_paper_id: null },
  ...over,
})
const question = (over: Partial<PlanItem> = {}): PlanItem => ({ ...base, id: 'q1', kind: 'question', text: 'Why use softmax?', state: 'suggested', mark: null, ref: null, ...over })

function setPlan(items: PlanItem[], has_references = true) {
  planData.data = { items, has_references }
}

beforeEach(() => {
  patch.mockReset()
  remove.mockReset()
  refresh.mockReset()
  addQuestion.mutate.mockReset()
  addQuestion.error = null
  run.status = 'idle'
  refs.data = undefined
  refreshState.error = null
  setPlan([])
})

describe('BackgroundSection', () => {
  it('no references: shows Fetch references, which refreshes them', () => {
    setPlan([], false)
    render(<BackgroundSection paperId="p1" paper={PAPER} onShowReferences={vi.fn()} />)
    expect(screen.getByText("Pointers come from the paper's reference list.")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fetch references' }))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('a failed Fetch references says so', () => {
    setPlan([], false)
    refreshState.error = new Error('boom')
    render(<BackgroundSection paperId="p1" paper={PAPER} onShowReferences={vi.fn()} />)
    expect(screen.getByRole('alert').textContent).toBe("References couldn't be fetched. Try again.")
  })

  it('while the references are fetching, says so; once some land, the line goes', () => {
    setPlan([], false)
    refs.data = { state: 'fetching', rows: [] }
    const { rerender } = render(<BackgroundSection paperId="p1" paper={PAPER} onShowReferences={vi.fn()} />)
    expect((screen.getByRole('button', { name: 'Fetching references…' }) as HTMLButtonElement).disabled).toBe(true)
    refs.data = { state: 'ready', rows: [{ id: 'r1' }] }
    rerender(<BackgroundSection paperId="p1" paper={PAPER} onShowReferences={vi.fn()} />)
    expect(screen.queryByText("Pointers come from the paper's reference list.")).toBeNull()
  })

  it("a concept's radio saves its mark", () => {
    setPlan([concept()])
    render(<BackgroundSection paperId="p1" paper={PAPER} onShowReferences={vi.fn()} />)
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Transformers' })).getByRole('radio', { name: 'look up' }))
    expect(patch).toHaveBeenCalledWith({ itemId: 'b1', body: { mark: 'look_up' } })
  })

  it('a library pointer links to the copy, a reference pointer opens References, none reads no source found', () => {
    const onShowReferences = vi.fn()
    setPlan([
      concept({ id: 'a', text: 'In library', ref: { id: 'r1', title: 'T', year: 2017, first_author: 'Vaswani', library_paper_id: 'lp1' } }),
      concept({ id: 'b', text: 'Cited', ref: { id: 'r2', title: 'T2', year: null, first_author: null, library_paper_id: null } }),
      concept({ id: 'c', text: 'Unknown', ref: null }),
    ])
    render(<BackgroundSection paperId="p1" paper={PAPER} onShowReferences={onShowReferences} />)
    expect(screen.getByRole('link', { name: /In library/ }).getAttribute('href')).toBe('#/papers/lp1')
    const pointer = screen.getByRole('button', { name: 'T2' })
    expect(pointer.getAttribute('title')).toBe('cited by this paper')
    fireEvent.click(pointer)
    expect(onShowReferences).toHaveBeenCalledTimes(1)
    expect(screen.getByText('no source found')).toBeTruthy()
  })
})

describe('PlanSection', () => {
  it('a suggested question: Keep sends state kept, Drop deletes', () => {
    setPlan([question()])
    render(<PlanSection paperId="p1" onShowReferences={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Keep: Why use softmax?' }))
    expect(patch).toHaveBeenCalledWith({ itemId: 'q1', body: { state: 'kept' } })
    fireEvent.click(screen.getByRole('button', { name: 'Drop: Why use softmax?' }))
    expect(remove).toHaveBeenCalledWith('q1')
  })

  it('add question: a 422 not_a_question shows End it with a question mark.', () => {
    addQuestion.error = new ApiError('not_a_question', 422, { detail: 'not_a_question' })
    render(<PlanSection paperId="p1" onShowReferences={vi.fn()} />)
    expect(screen.getByText('End it with a question mark.')).toBeTruthy()
  })

  it('a kept question can be ticked done', () => {
    setPlan([question({ state: 'kept' })])
    render(<PlanSection paperId="p1" onShowReferences={vi.fn()} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Done: Why use softmax?' }))
    expect(patch).toHaveBeenCalledWith({ itemId: 'q1', body: { done: true } })
  })

  it('has no bulk keep', () => {
    setPlan([question(), question({ id: 'q2', text: 'Another?' })])
    render(<PlanSection paperId="p1" onShowReferences={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /keep all/i })).toBeNull()
  })
})
