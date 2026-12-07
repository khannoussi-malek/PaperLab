import { describe, expect, it } from 'vitest'
import type { QuizRound } from '@/entities'
import { cutLabel, canSaveNote, ownQuestionPrefill, quizEmptyText, quizSections, roundState, sectionTitle, stepLabel } from './quiz'

const round = (over: Partial<QuizRound> = {}): QuizRound => ({
  id: 'r1',
  step: 'problem',
  question: 'Why?',
  answer: null,
  answered_at: null,
  check: null,
  saved: false,
  skipped: false,
  cut: false,
  ...over,
})
const check = { lines: [], dropped: 0, model: 'm', created_at: '2026-12-07T10:00:00Z' }

describe('quizEmptyText', () => {
  const ready = { status: 'ready' } as const
  it('needs the full text first', () => {
    expect(quizEmptyText(ready, false, [{ role: 'intro' }])).toBe("Quiz needs the paper's full text.")
  })
  it('waits while the paper is still processing', () => {
    expect(quizEmptyText({ status: 'embedding' } as never, true, [{ role: 'intro' }])).toMatch(/Still processing/)
  })
  it('says when there are no sections, counting only the non-back ones', () => {
    expect(quizEmptyText(ready, true, [])).toBe('No sections found in this paper.')
    expect(quizEmptyText(ready, true, [{ role: 'back' }])).toBe('No sections found in this paper.')
  })
  it('is null when the quiz can run', () => {
    expect(quizEmptyText(ready, true, [{ role: 'intro' }])).toBeNull()
  })
  it('treats a missing paper as ready', () => {
    expect(quizEmptyText(undefined, true, [{ role: 'intro' }])).toBeNull()
  })
})

describe('quizSections, sectionTitle, stepLabel', () => {
  it('drops back matter and keeps reading order', () => {
    const kept = quizSections([{ role: 'intro', title: 'A' }, { role: 'back', title: 'B' }, { role: 'method', title: 'C' }])
    expect(kept.map((s) => s.title)).toEqual(['A', 'C'])
  })
  it('names the untitled first section', () => {
    expect(sectionTitle({ title: null })).toBe('Before the first heading')
    expect(sectionTitle({ title: '3.2 Attention' })).toBe('3.2 Attention')
  })
  it('gives each ladder step its label', () => {
    expect(stepLabel('problem')).toBe('problem')
    expect(stepLabel('why_hard')).toBe("why it's hard")
    expect(stepLabel('key_idea')).toBe('key idea')
    expect(stepLabel('evidence')).toBe('evidence')
    expect(stepLabel('assumed')).toBe("what's assumed")
  })
})

describe('roundState', () => {
  it('is skipped when the round was left unanswered for a newer question', () => {
    expect(roundState(round({ skipped: true }))).toBe('skipped')
  })
  it('is open until an answer is given', () => {
    expect(roundState(round())).toBe('open')
  })
  it('is checking-failed when answered but not checked', () => {
    expect(roundState(round({ answer: 'x' }))).toBe('checking-failed')
  })
  it('is checked once its check is stored', () => {
    expect(roundState(round({ answer: 'x', check }))).toBe('checked')
  })
})

describe('canSaveNote', () => {
  it('is on while an answered round is unsaved', () => {
    expect(canSaveNote([round({ answer: 'x', check, saved: true }), round({ id: 'r2', answer: 'y', check })])).toBe(true)
  })
  it('is off when every answered round is saved, or none is answered', () => {
    expect(canSaveNote([round({ answer: 'x', check, saved: true })])).toBe(false)
    expect(canSaveNote([round()])).toBe(false)
  })
})

describe('copy helpers', () => {
  it('prefills the chat with the section title', () => {
    expect(ownQuestionPrefill('3.2 Attention')).toBe('About "3.2 Attention": ')
    expect(ownQuestionPrefill(sectionTitle({ title: null }))).toBe('About "Before the first heading": ')
  })
  it('names the question as the quiz asked it', () => {
    expect(cutLabel(round({ cut: true }))).toBe('This section is long; the quiz used its first part.')
    expect(cutLabel(round())).toBeNull()
  })
})
