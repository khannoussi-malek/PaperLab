import { describe, expect, it } from 'vitest'
import type { Hit } from '@/entities'
import { EXCLUDE_REASONS, canAccept, reasonLabel, rowStatus, stage2Label, suggestionDetail } from '@/features/search/hitReview'

describe('reasonLabel', () => {
  it('gives words for every stage-1 code and unspecified', () => {
    const expected: Record<string, string> = {
      wrong_topic: 'Wrong topic', wrong_study_type: 'Wrong study type', duplicate: 'Duplicate',
      language: 'Language', inaccessible: "Can't access", other: 'Other', unspecified: 'No reason given',
    }
    for (const code of [...EXCLUDE_REASONS, 'unspecified']) {
      expect(reasonLabel(code)).toBe(expected[code])
      expect(reasonLabel(code)).not.toContain('_')
    }
  })
  it('returns free text as written and a default for none', () => {
    expect(reasonLabel('not about LLMs')).toBe('not about LLMs')
    expect(reasonLabel(null)).toBe('No reason given')
    expect(reasonLabel(undefined)).toBe('No reason given')
  })
})

describe('stage2Label', () => {
  it('puts a stage-2 status in words', () => {
    expect(stage2Label('include')).toBe('Included')
    expect(stage2Label('exclude')).toBe('Excluded')
    expect(stage2Label(null)).toBe('Not assessed')
  })
})

const hit = (over: Partial<Hit>) => ({ stage1_status: null, suggestion: null, suggestion_flags: [], ...over }) as Hit

describe('rowStatus', () => {
  it.each<[string, Partial<Hit>, string]>([
    ['nothing yet', {}, 'Unreviewed'],
    ['the reader decided', { stage1_status: 'relevant' }, 'Relevant'],
    ['the decision wins over the AI', { stage1_status: 'not_relevant', suggestion: 'include', suggestion_relevance: 5 }, 'Not relevant'],
    ['the AI says include', { suggestion: 'include', suggestion_relevance: 5 }, 'AI: include 5/5'],
    ['the AI says exclude, no score', { suggestion: 'exclude', suggestion_reason: 'wrong_topic' }, 'AI: exclude'],
    ['the AI is unsure', { suggestion: 'unsure', suggestion_relevance: 3 }, 'AI: unsure 3/5'],
    ['a low confidence says check', { suggestion: 'include', suggestion_relevance: 5, suggestion_confidence: 'low' }, 'AI: include 5/5 · check'],
    ['a quote that is not there says check', { suggestion: 'include', suggestion_flags: ['quote_dropped'] }, 'AI: include · check'],
    ['a failed rating says so, not that nothing was tried', { suggestion: 'unsure', suggestion_flags: ['model_error'] }, 'AI: no rating'],
  ])('%s', (_name, over, text) => {
    expect(rowStatus(hit(over))).toBe(text)
  })
})

describe('suggestionDetail', () => {
  it('says the suggestion, score and every warning in words', () => {
    expect(suggestionDetail(hit({ suggestion: 'exclude', suggestion_reason: 'wrong_topic', suggestion_relevance: 1, suggestion_confidence: 'low', suggestion_flags: ['quote_dropped'] })))
      .toBe("AI suggests: exclude · wrong topic · 1/5 · low confidence · a quote didn't match")
    expect(suggestionDetail(hit({ suggestion: 'unsure', suggestion_flags: ['model_error'] }))).toBe("The AI couldn't rate this one")
    expect(suggestionDetail(hit({}))).toBeNull()
  })
})

describe('canAccept', () => {
  it('only an include or exclude on a result nobody has decided', () => {
    expect(canAccept(hit({ suggestion: 'include' }))).toBe(true)
    expect(canAccept(hit({ suggestion: 'exclude' }))).toBe(true)
    expect(canAccept(hit({ suggestion: 'unsure' }))).toBe(false)
    expect(canAccept(hit({ suggestion: 'include', stage1_status: 'maybe' }))).toBe(false)
    expect(canAccept(hit({}))).toBe(false)
  })
})
