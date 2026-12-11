// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MarksOut, NuggetDraft, Paper, PaperMark } from '@/entities'
import { ApiError } from '@/services/api'
import { NuggetsSection } from './NuggetsSection'

const marks: { data: MarksOut | undefined } = { data: undefined }
const draft: { data: NuggetDraft | null | undefined } = { data: undefined }
const keep = { mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null as Error | null }
const drop = { mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null as Error | null }
const run = { status: 'idle', host: null as string | null, problem: null, progress: null, start: vi.fn(), confirm: vi.fn(), stop: vi.fn() }

vi.mock('@/services/queries/marks', () => ({ usePaperMarks: () => marks }))
vi.mock('@/services/queries/nuggets', () => ({ useNuggets: () => draft, useKeepNugget: () => keep, useDropNugget: () => drop }))
vi.mock('./useNuggetsRun', () => ({ useNuggetsRun: () => run }))

const PAPER = { has_pdf: true, status: 'ready' } as Paper
const mark = (id: string): PaperMark =>
  ({ id, category: 'claim', quote: `Quote of ${id}`, page: 2, bbox: [], chunk_id: 'c1', section_chunk_id: 's1', state: 'kept', recoloured: false }) as PaperMark
const DRAFT: NuggetDraft = {
  output_id: 'o1',
  created_at: '2026-12-08T10:00:00Z',
  n_marks: 3,
  stale: false,
  lines: [
    { index: 0, type: 'claim', text: 'Attention can replace recurrence.', marks: [{ id: 'm1', k: 1, quote: 'Quote of m1', page: 2, kept: true }], state: 'offered', note_id: null },
    { index: 1, type: 'method', text: 'Train for one day.', marks: [{ id: 'm2', k: 2, quote: 'Quote of m2', page: 3, kept: true }], state: 'kept', note_id: 'n1' },
    { index: 2, type: 'idea', text: 'A dropped idea.', marks: [{ id: 'm3', k: 3, quote: 'Quote of m3', page: 4, kept: true }], state: 'dropped', note_id: null },
  ],
}

const renderSection = (onJump = vi.fn(), onWrite = vi.fn()) =>
  render(<NuggetsSection paperId="p1" paper={PAPER} onJump={onJump} onWrite={onWrite} />)

beforeEach(() => {
  marks.data = { marks: [mark('m1'), mark('m2'), mark('m3')], sections: [] }
  draft.data = DRAFT
  keep.mutate.mockReset()
  drop.mutate.mockReset()
  keep.error = null
  drop.error = null
  run.status = 'idle'
})

describe('NuggetsSection', () => {
  it('shows the quote before Keep', () => {
    renderSection()
    const quote = screen.getByText('Quote of m1')
    const keepButton = screen.getByRole('button', { name: 'Keep: Attention can replace recurrence.' })
    expect(quote.compareDocumentPosition(keepButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Claim')).toBeTruthy()
  })

  it('Keep calls keep with the line index; a kept line reads Kept as a note', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Keep: Attention can replace recurrence.' }))
    expect(keep.mutate).toHaveBeenCalledWith({ outputId: 'o1', index: 0 }, expect.anything())
    expect(drop.reset).toHaveBeenCalled() // an old drop failure no longer shows
    expect(screen.getByText('Train for one day.')).toBeTruthy()
    expect(screen.getByText('Kept as a note')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Keep: Train for one day.' })).toBeNull()
  })

  it('Drop calls drop; a dropped line is hidden', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Drop: Attention can replace recurrence.' }))
    expect(drop.mutate).toHaveBeenCalledWith({ outputId: 'o1', index: 0 }, expect.anything())
    expect(keep.reset).toHaveBeenCalled()
    expect(screen.queryByText('A dropped idea.')).toBeNull()
  })

  it('a mark button jumps to its mark', () => {
    const onJump = vi.fn()
    renderSection(onJump)
    fireEvent.click(screen.getByRole('button', { name: '[M1] Show mark' }))
    expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }))
  })

  it('under three kept marks there is no Suggest button, only the line saying how to get one', () => {
    marks.data = { marks: [mark('m1'), mark('m2')], sections: [] }
    draft.data = null
    renderSection()
    expect(screen.queryByRole('button', { name: 'Suggest nuggets' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Write a nugget' })).toBeTruthy()
    expect(screen.getByText('Keep 3 marks in First pass to get suggestions.')).toBeTruthy()
  })

  it('stale shows the alert', () => {
    draft.data = { ...DRAFT, stale: true }
    renderSection()
    expect(screen.getByRole('alert').textContent).toBe('Some marks this draft rests on have changed. Suggest again.')
    expect(screen.getByRole('button', { name: 'Suggest again' })).toBeTruthy()
  })

  it('nothing offered left shows the empty line', () => {
    draft.data = { ...DRAFT, lines: DRAFT.lines.filter((line) => line.state !== 'offered') }
    renderSection()
    expect(screen.getByText('No new nuggets in this draft. Keep more marks, or suggest again.')).toBeTruthy()
  })

  it('the quote comes from the draft, so it shows before the marks load; a dropped mark says so', () => {
    marks.data = undefined
    draft.data = { ...DRAFT, lines: [{ ...DRAFT.lines[0], marks: [{ ...DRAFT.lines[0].marks[0], kept: false }] }] }
    renderSection()
    expect(screen.getByText('Quote of m1')).toBeTruthy()
    expect(screen.getByText('(no longer kept)')).toBeTruthy()
    expect(screen.getByRole('button', { name: '[M1] Show mark' }).hasAttribute('disabled')).toBe(true)
  })

  it('a keep or drop that fails says so', () => {
    keep.error = new ApiError('boom', 500, {})
    const { rerender } = renderSection()
    expect(screen.getByRole('alert').textContent).toBe("The nugget couldn't be kept. Try again.")
    keep.error = null
    drop.error = new ApiError('line_not_found', 404, { detail: 'line_not_found' })
    rerender(<NuggetsSection paperId="p1" paper={PAPER} onJump={vi.fn()} onWrite={vi.fn()} />)
    expect(screen.getByRole('alert').textContent).toBe("The nugget couldn't be dropped. Try again.")
  })

  it('focus moves to the heading once Keep succeeds, since the button goes away; a failed Keep leaves it', () => {
    renderSection()
    const button = screen.getByRole('button', { name: 'Keep: Attention can replace recurrence.' })
    button.focus()
    fireEvent.click(button)
    expect(document.activeElement).toBe(button)
    const options = keep.mutate.mock.calls[0][1] as { onSuccess: () => void }
    options.onSuccess()
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Nuggets' }))
  })

  it('a cloud model asks first', () => {
    run.status = 'confirm'
    run.host = 'api.example.com'
    renderSection()
    expect(screen.getByText('Your kept marks go to api.example.com. Suggest nuggets?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Send and suggest' }))
    expect(run.confirm).toHaveBeenCalled()
  })
})

it('Write a nugget opens a note of kind Nugget, whatever the marks', () => {
  marks.data = { marks: [], sections: [] }
  const onWrite = vi.fn()
  renderSection(vi.fn(), onWrite)
  fireEvent.click(screen.getByRole('button', { name: 'Write a nugget' }))
  expect(onWrite).toHaveBeenCalledOnce()
})
