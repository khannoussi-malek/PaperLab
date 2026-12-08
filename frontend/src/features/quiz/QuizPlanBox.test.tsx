// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Plan, PlanItem } from '@/entities'
import { QuizPlanBox } from './QuizPlanBox'

const patch = vi.fn()
const planData: { data: Plan | undefined } = { data: undefined }
vi.mock('@/services/queries/readingPlan', () => ({
  usePlan: () => planData,
  usePatchPlanItem: () => ({ mutate: patch }),
}))

const base = { paper_id: 'p1', provenance: 'llm', created_at: '2026-12-08T10:00:00Z' } as const
const look = (over: Partial<PlanItem> = {}): PlanItem => ({
  ...base,
  id: 'b1',
  kind: 'background',
  text: 'Transformers',
  state: 'kept',
  mark: 'look_up',
  done: false,
  ref: null,
  ...over,
})
const question = (over: Partial<PlanItem> = {}): PlanItem => ({
  ...base,
  id: 'q1',
  kind: 'question',
  text: 'Why use softmax?',
  state: 'kept',
  mark: null,
  done: false,
  ref: null,
  ...over,
})

function setItems(items: PlanItem[]) {
  planData.data = { items, has_references: true }
}

beforeEach(() => {
  patch.mockReset()
  setItems([])
})

function renderBox() {
  const onAskYourOwn = vi.fn()
  render(<QuizPlanBox paperId="p1" onAskYourOwn={onAskYourOwn} onShowReferences={vi.fn()} />)
  return { onAskYourOwn }
}

describe('QuizPlanBox', () => {
  it('is hidden when the plan is empty, also when every item is done', () => {
    const { container } = render(<QuizPlanBox paperId="p1" onAskYourOwn={vi.fn()} onShowReferences={vi.fn()} />)
    expect(container.innerHTML).toBe('')
    setItems([look({ done: true }), question({ done: true })])
    const again = render(<QuizPlanBox paperId="p1" onAskYourOwn={vi.fn()} onShowReferences={vi.fn()} />)
    expect(again.container.innerHTML).toBe('')
  })

  it('title counts look-ups and questions', () => {
    setItems([look(), question(), question({ id: 'q2', text: 'Another?' })])
    renderBox()
    expect(screen.getByText('Your plan · 1 look-up · 2 questions')).toBeTruthy()
  })

  it('Ask ↗ passes the question text unchanged', () => {
    setItems([question({ text: '  Why use softmax?  ' })])
    const { onAskYourOwn } = renderBox()
    fireEvent.click(screen.getByRole('button', { name: 'Ask: Why use softmax?' }))
    expect(onAskYourOwn).toHaveBeenCalledWith('  Why use softmax?  ')
  })

  it('done ticks send done true', () => {
    setItems([question()])
    renderBox()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Done: Why use softmax?' }))
    expect(patch).toHaveBeenCalledWith({ itemId: 'q1', body: { done: true } })
  })
})
