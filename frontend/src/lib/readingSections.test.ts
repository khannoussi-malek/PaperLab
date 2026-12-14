import { describe, expect, it } from 'vitest'
import type { Role } from '@/entities'
import { readingSections } from './readingSections'

const section = (role: Role, title: string | null, page = 1) => ({ role, title, page })

describe('readingSections', () => {
  it('drops back matter and keeps reading order', () => {
    const kept = readingSections([section('intro', 'A'), section('back', 'B'), section('method', 'C')])
    expect(kept.map((s) => s.title)).toEqual(['A', 'C'])
  })
  const titles = (sections: ReturnType<typeof section>[]) => readingSections(sections).map((s) => s.title)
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
})
