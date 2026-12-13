// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FiveCsDraft, MarksOut, Paper, PaperMark } from '@/entities'
import { ApiError } from '@/services/api'
import { FiveCsDraftSection } from './FiveCsDraftSection'

const marks: { data: MarksOut | undefined } = { data: undefined }
const draft: { data: FiveCsDraft | null | undefined } = { data: undefined }
const save = { mutate: vi.fn(), isError: false, isSuccess: false, error: null as Error | null, variables: undefined as { outputId: string } | undefined }
const run = { status: 'idle', host: null, problem: null, progress: null, start: vi.fn(), confirm: vi.fn(), stop: vi.fn() }

vi.mock('@/services/queries/marks', () => ({ usePaperMarks: () => marks }))
vi.mock('@/services/queries/fiveCsDraft', () => ({ useFiveCsDraft: () => draft, useSaveDraftNote: () => save }))
vi.mock('./useDraftRun', () => ({ useDraftRun: () => run }))

const PAPER = { has_pdf: true, status: 'ready' } as Paper
const mark = (id: string, state: PaperMark['state'] = 'kept'): PaperMark =>
  ({ id, category: 'claim', quote: `Quote ${id}`, page: 2, bbox: [], chunk_id: 'c1', section_chunk_id: 's1', state, recoloured: false }) as PaperMark
const THREE = [mark('m1'), mark('m2'), mark('m3')]
const DRAFT: FiveCsDraft = {
  output_id: 'o1',
  created_at: '2026-12-08T10:00:00Z',
  n_marks: 3,
  stale: false,
  lines: [
    { c: 'category', text: 'A question about recurrence.', marks: [{ id: 'm1', k: 1 }] },
    { c: 'context', text: 'Recurrence was the default.', marks: [{ id: 'm2', k: 2 }, { id: 'm3', k: 3 }] },
  ],
}

function renderSection(onJump = vi.fn(), paper: Paper | undefined = PAPER) {
  return render(<FiveCsDraftSection paperId="p1" paper={paper} onJump={onJump} />)
}
const keepButton = (name: string) => screen.getByRole('button', { name: `Keep: ${name}` })

beforeEach(() => {
  marks.data = { marks: THREE, sections: [] }
  draft.data = DRAFT
  save.mutate.mockReset()
  save.isError = false
  save.isSuccess = false
  save.error = null
  save.variables = undefined
  run.status = 'idle'
})

describe('FiveCsDraftSection', () => {
  it.each([null, DRAFT])('under three kept marks: no draft button it could not run, only the hint', (data) => {
    marks.data = { marks: [mark('m1'), mark('m2')], sections: [] }
    draft.data = data
    renderSection()
    expect(screen.queryByRole('button', { name: /^Draft (from my marks|again)$/ })).toBeNull()
    expect(screen.getByText('Keep at least 3 marks to draft the five Cs.')).toBeTruthy()
  })

  it('shows the lines with their mark buttons; a mark button jumps to its mark', () => {
    const onJump = vi.fn()
    renderSection(onJump)
    expect(screen.getByText('AI, from 3 marks you kept')).toBeTruthy()
    expect(screen.getByText('A question about recurrence.')).toBeTruthy()
    expect(screen.getByText('Clarity')).toBeTruthy()
    expect(screen.getByText('yours: how did it read?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '[M3] Show mark' }))
    expect(onJump).toHaveBeenCalledWith(THREE[2])
  })

  it('a cited mark that is no longer kept has its button disabled', () => {
    marks.data = { marks: [mark('m1'), mark('m2', 'suggested'), mark('m3')], sections: [] }
    renderSection()
    expect((screen.getByRole('button', { name: '[M2] Show mark' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('Save is disabled until a line is kept, then sends only the kept Cs', () => {
    renderSection()
    const save_ = screen.getByRole('button', { name: 'Save kept lines as a five Cs note' })
    expect(save_.hasAttribute('disabled')).toBe(true)
    fireEvent.click(keepButton('Category'))
    expect(keepButton('Category').getAttribute('aria-pressed')).toBe('true')
    expect(save_.hasAttribute('disabled')).toBe(false)
    fireEvent.click(save_)
    expect(save.mutate).toHaveBeenCalledWith({ outputId: 'o1', keep: ['category'] })
  })

  it('after a save, says so for this draft', () => {
    save.isSuccess = true
    save.variables = { outputId: 'o1' }
    renderSection()
    expect(screen.getByRole('status').textContent).toBe('Saved as a five Cs note.')
  })

  it('a kept line whose cited mark is no longer kept disables Save and says so', () => {
    marks.data = { marks: [mark('m1', 'dropped'), mark('m2'), mark('m3')], sections: [] }
    renderSection()
    fireEvent.click(keepButton('Category'))
    expect(screen.getByRole('button', { name: 'Save kept lines as a five Cs note' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByText('Some marks this draft rests on have changed. Draft again.')).toBeTruthy()
  })

  it('a changed mark cited only by an unkept line does not block the kept ones', () => {
    marks.data = { marks: [mark('m1'), mark('m2', 'dropped'), mark('m3')], sections: [] }
    draft.data = { ...DRAFT, stale: true } // the server's flag covers every line; only kept lines count
    renderSection()
    fireEvent.click(keepButton('Category'))
    expect(screen.getByRole('button', { name: 'Save kept lines as a five Cs note' }).hasAttribute('disabled')).toBe(false)
    expect(screen.queryByText('Some marks this draft rests on have changed. Draft again.')).toBeNull()
  })

  it('a draft with no kept line says so', () => {
    draft.data = { ...DRAFT, lines: [] }
    renderSection()
    expect(screen.getByText('The model drafted no line the rules keep. Draft again.')).toBeTruthy()
  })

  it('a save refused as draft_stale shows the same line', () => {
    save.isError = true
    save.error = new ApiError('draft_stale', 409, { detail: 'draft_stale' })
    save.variables = { outputId: 'o1' }
    renderSection()
    expect(screen.getByText('Some marks this draft rests on have changed. Draft again.')).toBeTruthy()
  })

  it('a new draft resets the choices', () => {
    const view = renderSection()
    fireEvent.click(keepButton('Category'))
    draft.data = { ...DRAFT, output_id: 'o2' }
    view.rerender(<FiveCsDraftSection paperId="p1" paper={PAPER} onJump={vi.fn()} />)
    expect(keepButton('Category').getAttribute('aria-pressed')).toBe('false')
  })

  it('has no keep-all control, and each line has its own Keep and Drop', () => {
    renderSection()
    expect(screen.queryByRole('button', { name: /keep all/i })).toBeNull()
    const row = screen.getByText('Recurrence was the default.').closest('li') as HTMLElement
    expect(within(row).getByRole('button', { name: 'Keep: Context' })).toBeTruthy()
    expect(within(row).getByRole('button', { name: 'Drop: Context' })).toBeTruthy()
  })
})
