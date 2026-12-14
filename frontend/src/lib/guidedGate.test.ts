// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Role } from '@/entities'
import { GUIDED_KEY, briefGate, evidenceGate, loadGuided, useGuidedReading } from './guidedGate'

const sec = (first: string, chunks: string[], role: Role = 'method', title = 'Method') => ({ first_chunk_id: first, chunk_ids: chunks, role, title, page: 1 })
const sections = [sec('a', ['a1', 'a2']), sec('b', ['b1']), sec('z', ['z1'], 'back')]

beforeEach(() => localStorage.clear())

describe('loadGuided', () => {
  it('is off by default, and only "on" turns it on', () => {
    expect(loadGuided(localStorage)).toBe(false)
    localStorage.setItem(GUIDED_KEY, 'on')
    expect(loadGuided(localStorage)).toBe(true)
    localStorage.setItem(GUIDED_KEY, 'junk')
    expect(loadGuided(localStorage)).toBe(false)
  })
})

describe('briefGate', () => {
  it('never folds while the setting is off', () => {
    expect(briefGate(false, ['a1'], sections, new Set())).toEqual({ folded: false })
  })
  it('folds with the unread sections the lens covers', () => {
    expect(briefGate(true, ['a1', 'b1'], sections, new Set(['a']))).toEqual({ folded: true, left: 1 })
  })
  it('counts only the covered sections, not the rest of the paper', () => {
    expect(briefGate(true, ['a1'], sections, new Set())).toEqual({ folded: true, left: 1 })
  })
  it('opens once every covered section is ticked, and ignores back matter the lens covers', () => {
    expect(briefGate(true, ['a1', 'z1'], sections, new Set(['a']))).toEqual({ folded: false })
  })
})

describe('evidenceGate', () => {
  it('never folds while the setting is off', () => {
    expect(evidenceGate(false, sections, new Set(), false)).toEqual({ folded: false })
  })
  it('folds until every non-back section is ticked', () => {
    expect(evidenceGate(true, sections, new Set(['a']), false)).toEqual({ folded: true, left: 1 })
    expect(evidenceGate(true, sections, new Set(['a', 'b']), false)).toEqual({ folded: false })
  })
  it('opens once the summary note has a check, however many sections are unticked', () => {
    expect(evidenceGate(true, sections, new Set(), true)).toEqual({ folded: false })
  })
})

describe('title and author lines before the abstract, which no list shows, so they can never be ticked', () => {
  const paper = [sec('t', ['t1'], 'other', 'Austin Xu'), sec('a', ['a1'], 'abstract', 'ABSTRACT'), sec('b', ['b1'])]
  it('never hold the Evidence card', () => {
    expect(evidenceGate(true, paper, new Set(), false)).toEqual({ folded: true, left: 2 })
    expect(evidenceGate(true, paper, new Set(['a', 'b']), false)).toEqual({ folded: false })
  })
  it('never hold a brief', () => {
    expect(briefGate(true, ['t1', 'a1'], paper, new Set(['a']))).toEqual({ folded: false })
  })
})

describe('useGuidedReading', () => {
  it('starts off, stores the switch, and reports it to every reader of the setting', () => {
    const first = renderHook(() => useGuidedReading())
    const second = renderHook(() => useGuidedReading())
    expect(first.result.current[0]).toBe(false)
    act(() => first.result.current[1](true))
    expect(localStorage.getItem(GUIDED_KEY)).toBe('on')
    expect(first.result.current[0]).toBe(true)
    expect(second.result.current[0]).toBe(true)
  })
})
