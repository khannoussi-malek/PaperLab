import { describe, expect, it } from 'vitest'
import type { PaperMark } from '@/entities'
import { nextToCheck, pass1EmptyState, toCheckCount } from './pass1'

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
  it('waits while the paper is still processing', () => {
    expect(pass1EmptyState({ has_pdf: true, status: 'embedding' } as never, 0)).toBe('This paper is still processing.')
  })
  it('has nothing to say once it can run, or once marks exist', () => {
    expect(pass1EmptyState({ has_pdf: true, status: 'ready' } as never, 0)).toBeNull()
    expect(pass1EmptyState({ has_pdf: false, status: 'ready' } as never, 3)).toBeNull()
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
