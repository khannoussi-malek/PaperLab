import { describe, expect, it } from 'vitest'
import type { PaperMark } from '@/entities'
import { MARKS_INTRO, canMark, groupBySection, markAt, nextToCheck, pass1EmptyState, toCheckCount } from './pass1'

const mark = (id: string, state: PaperMark['state'] = 'suggested'): PaperMark => ({
  id,
  category: 'claim',
  quote: 'A quote of more than six words here.',
  page: 1,
  bbox: [],
  chunk_id: 'c',
  section_chunk_id: 's',
  state,
  recoloured: false,
})

describe('pass1EmptyState', () => {
  it('says the marks need the full text when the paper has no PDF', () => {
    expect(pass1EmptyState({ has_pdf: false, status: 'ready' } as never, 0)).toBe("Marks need the paper's full text.")
  })
  it('waits while the paper is still processing, at any stage before ready', () => {
    for (const status of ['uploaded', 'extracting', 'chunking', 'embedding', 'enriching'])
      expect(pass1EmptyState({ has_pdf: true, status } as never, 0)).toBe('This paper is still processing.')
  })
  it('says when the paper failed to process', () => {
    expect(pass1EmptyState({ has_pdf: true, status: 'failed' } as never, 0)).toBe("This paper couldn't be processed, so it can't be marked.")
  })
  it('says what marks are before the first run', () => {
    expect(pass1EmptyState({ has_pdf: true, status: 'ready' } as never, 0)).toBe(MARKS_INTRO)
  })
  it('has nothing to say once marks exist', () => {
    expect(pass1EmptyState({ has_pdf: false, status: 'ready' } as never, 3)).toBeNull()
  })
  it('lets the run start only when the paper can be marked', () => {
    expect(canMark({ has_pdf: true, status: 'ready' } as never)).toBe(true)
    expect(canMark({ has_pdf: false, status: 'ready' } as never)).toBe(false)
    expect(canMark({ has_pdf: true, status: 'embedding' } as never)).toBe(false)
    expect(canMark(undefined)).toBe(false)
  })
})

describe('toCheckCount and nextToCheck', () => {
  const marks = [mark('a'), mark('b', 'kept'), mark('c'), mark('d')]
  it('counts the marks still to check', () => {
    expect(toCheckCount(marks)).toBe(3)
  })
  it('goes to the next mark still to check, wrapping round, and never to the same mark', () => {
    expect(nextToCheck(marks, 'a')).toBe('c')
    expect(nextToCheck(marks, 'c')).toBe('d')
    expect(nextToCheck(marks, 'd')).toBe('a')
  })
  it('is null when no other mark is left to check', () => {
    expect(nextToCheck([mark('a'), mark('b', 'kept')], 'a')).toBeNull()
    expect(nextToCheck([], 'a')).toBeNull()
  })
})

describe('markAt', () => {
  const at = (id: string, page: number, bbox: number[][]) => ({ ...mark(id), page, bbox }) as PaperMark
  const marks = [at('a', 2, [[10, 10, 200, 20]]), at('b', 2, [[10, 30, 200, 40]])]

  it('finds the mark whose underline (a band on the rect bottom edge) holds the point', () => {
    expect(markAt(marks, 2, [100, 19.5])?.id).toBe('a')
    expect(markAt(marks, 2, [100, 41])?.id).toBe('b')
  })
  it('ignores the middle of the line, so clicking text still selects it', () => {
    expect(markAt(marks, 2, [100, 14])).toBeNull()
  })
  it('ignores other pages and points beside the line', () => {
    expect(markAt(marks, 3, [100, 19.5])).toBeNull()
    expect(markAt(marks, 2, [205, 19.5])).toBeNull()
  })
})

describe('groupBySection', () => {
  it('lists a section\'s marks in reading order (page, then line, then column), whatever order they came in', () => {
    const at = (id: string, page: number, bbox: number[][]) => ({ ...mark(id), page, bbox }) as PaperMark
    const marks = [at('low', 1, [[72, 300, 200, 310]]), at('next-page', 2, [[72, 50, 200, 60]]), at('right', 1, [[300, 100, 400, 110]]), at('top', 1, [[72, 100, 200, 110]])]
    const section = { title: 'Intro', role: 'body', first_chunk_id: 's' } as never
    expect(groupBySection(marks, [section], [])[0].marks.map((m) => m.id)).toEqual(['top', 'right', 'low', 'next-page'])
  })
})
