import { describe, expect, it } from 'vitest'
import type { PlanItem, PlanRef } from '@/entities'
import { planOf, planTitle, pointerOf, refLabel } from '@/lib/readingPlan'

const item = (over: Partial<PlanItem> = {}): PlanItem => ({
  id: 'i1',
  paper_id: 'p1',
  kind: 'background',
  text: 'Transformers',
  provenance: 'llm',
  state: 'kept',
  mark: 'look_up',
  done: false,
  ref: null,
  created_at: '2026-12-08T10:00:00Z',
  ...over,
})
const ref = (over: Partial<PlanRef> = {}): PlanRef => ({
  id: 'r1',
  title: 'Attention Is All You Need',
  year: 2017,
  first_author: 'Ashish Vaswani',
  library_paper_id: null,
  ...over,
})

describe('planOf', () => {
  it('keeps background look-ups and kept questions that are not done, in order', () => {
    const items = [
      item({ id: 'a', mark: 'look_up' }),
      item({ id: 'b', mark: 'known' }),
      item({ id: 'c', mark: 'look_up', done: true }),
      item({ id: 'd', kind: 'question', mark: null, state: 'kept' }),
      item({ id: 'e', kind: 'question', mark: null, state: 'suggested' }),
      item({ id: 'f', kind: 'question', mark: null, state: 'kept', done: true }),
      item({ id: 'g', kind: 'question', mark: null, state: 'kept' }),
    ]
    const plan = planOf(items)
    expect(plan.lookUps.map((i) => i.id)).toEqual(['a'])
    expect(plan.questions.map((i) => i.id)).toEqual(['d', 'g'])
  })
})

describe('planTitle', () => {
  it('uses plural forms by default and singular for one', () => {
    expect(planTitle({ lookUps: [item()], questions: [item({ id: 'q', kind: 'question', mark: null }), item({ id: 'r', kind: 'question', mark: null })] })).toBe(
      'Your plan · 1 look-up · 2 questions',
    )
    expect(planTitle({ lookUps: [item(), item({ id: 'x' })], questions: [item({ id: 'q', kind: 'question', mark: null })] })).toBe(
      'Your plan · 2 look-ups · 1 question',
    )
  })
})

describe('pointerOf', () => {
  it('a library copy is a library pointer', () => {
    expect(pointerOf(item({ ref: ref({ library_paper_id: 'lp1' }) }))).toEqual({
      kind: 'library',
      paperId: 'lp1',
      label: 'Vaswani 2017',
    })
  })

  it('a reference without a library copy is a reference pointer', () => {
    expect(pointerOf(item({ ref: ref() }))).toEqual({ kind: 'reference', label: 'Vaswani 2017', title: 'Attention Is All You Need' })
  })

  it('no ref is none', () => {
    expect(pointerOf(item({ ref: null }))).toEqual({ kind: 'none' })
  })
})

describe('refLabel', () => {
  it('is the first author surname and the year', () => {
    expect(refLabel(ref())).toBe('Vaswani 2017')
    expect(refLabel(ref({ first_author: '  ' }))).toBe('Attention Is All You Need 2017')
  })

  it('omits the year when there is none', () => {
    expect(refLabel(ref({ year: null }))).toBe('Vaswani')
  })

  it('falls back to the title when there is no author', () => {
    expect(refLabel(ref({ first_author: null, year: null }))).toBe('Attention Is All You Need')
    expect(refLabel(ref({ first_author: null }))).toBe('Attention Is All You Need 2017')
  })
})
