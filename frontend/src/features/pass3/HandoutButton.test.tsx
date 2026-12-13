// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Note } from '@/entities'
import { HandoutButton } from './HandoutButton'
import { hasHandout } from './handout'

const notes: { data: Note[] | undefined } = { data: undefined }
const typed: { data: unknown[] | undefined } = { data: undefined }
vi.mock('@/services/queries/notes', () => ({ useNotes: () => notes }))
vi.mock('@/services/queries/linksDraft', () => ({ useTypedLinks: () => typed }))

const note = (kind: string, provenance = 'human', body = 'text') => ({ kind, provenance, body }) as Note

beforeEach(() => {
  notes.data = []
  typed.data = []
})

describe('the handout', () => {
  it('has content once the reader keeps a nugget, an open problem, a link or writes a summary', () => {
    expect(hasHandout([], 0)).toBe(false)
    expect(hasHandout([note('summary', 'llm')], 0)).toBe(false) // an untouched AI summary is not the reader's
    expect(hasHandout([note('summary', 'llm_edited')], 0)).toBe(true)
    expect(hasHandout([note('summary', 'human')], 0)).toBe(true)
    expect(hasHandout([note('summary', 'human', '  ')], 0)).toBe(false) // an empty summary is no section
    expect(hasHandout([note('nugget', 'llm')], 0)).toBe(true)
    expect(hasHandout([note('future_work', 'llm')], 0)).toBe(true)
    expect(hasHandout([note('qa')], 1)).toBe(true)
  })

  it('says what it needs with nothing to hand out, and is a download link once there is', () => {
    const view = render(<HandoutButton paperId="p1" />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('Keep a nugget, a link or an open problem to get a one-page handout.')).toBeTruthy()
    notes.data = [note('nugget', 'llm')]
    view.rerender(<HandoutButton paperId="p1" />)
    const link = screen.getByRole('link', { name: 'Handout' })
    expect(link.getAttribute('href')).toBe('/api/papers/p1/handout.md')
    expect(link.hasAttribute('download')).toBe(true)
  })
})
