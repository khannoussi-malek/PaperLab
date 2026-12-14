import { describe, expect, it } from 'vitest'
import type { QuizRound, Role } from '@/entities'
import { cutLabel, canSaveNote, ownQuestionPrefill, quizEmptyText, quizSections, roundState, sectionTitle, stepLabel } from './quiz'

const section = (role: Role, title: string | null, page = 1) => ({ role, title, page })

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
    expect(quizEmptyText(ready, false, [section('intro', 'A')])).toBe("Quiz needs the paper's full text.")
  })
  it('waits while the paper is still processing', () => {
    expect(quizEmptyText({ status: 'embedding' } as never, true, [section('intro', 'A')])).toMatch(/Still processing/)
  })
  it('says when there are no sections, counting only the non-back ones', () => {
    expect(quizEmptyText(ready, true, [])).toBe('No sections found in this paper.')
    expect(quizEmptyText(ready, true, [section('back', 'A')])).toBe('No sections found in this paper.')
  })
  it('is null when the quiz can run', () => {
    expect(quizEmptyText(ready, true, [section('intro', 'A')])).toBeNull()
  })
  it('treats a missing paper as ready', () => {
    expect(quizEmptyText(undefined, true, [section('intro', 'A')])).toBeNull()
  })
})

describe('quizSections, sectionTitle, stepLabel', () => {
  it('drops back matter and keeps reading order', () => {
    const kept = quizSections([section('intro', 'A'), section('back', 'B'), section('method', 'C')])
    expect(kept.map((s) => s.title)).toEqual(['A', 'C'])
  })
  const titles = (sections: ReturnType<typeof section>[]) => quizSections(sections).map((s) => s.title)
  it('leaves out the title and author lines before the abstract', () => {
    expect(titles([section('other', null), section('other', 'Austin Xu'), section('other', 'Will Monroe'), section('abstract', 'ABSTRACT'), section('other', 'KEYWORDS'), section('intro', '1 Introduction')])).toEqual(['ABSTRACT', 'KEYWORDS', '1 Introduction'])
  })
  it('keeps the untitled opening when no heading says abstract: its text is in there', () => {
    expect(titles([section('other', null), section('other', 'Austin Xu'), section('intro', '1 Introduction')])).toEqual([null, '1 Introduction'])
  })
  it('keeps real sections that come before: numbered, past page 2, or with a role of their own', () => {
    const all = [section('other', '1 Overview'), section('other', 'Motive', 6), section('method', 'Approach'), section('intro', '2 Motivation', 7)]
    expect(titles(all)).toEqual(['1 Overview', 'Motive', 'Approach', '2 Motivation'])
  })
  it('keeps everything in a paper with neither an abstract nor an introduction', () => {
    expect(titles([section('other', 'Austin Xu'), section('other', 'Story')])).toEqual(['Austin Xu', 'Story'])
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
