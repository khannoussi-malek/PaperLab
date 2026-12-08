// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Paper, ProblemsDraft } from '@/entities'
import { ApiError } from '@/services/api'
import { OpenProblemsSection } from './OpenProblemsSection'

const draft: { data: ProblemsDraft | null | undefined } = { data: undefined }
const keep = { mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null as Error | null }
const drop = { mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null as Error | null }
const run = { status: 'idle', host: null as string | null, problem: null as string | null, start: vi.fn(), confirm: vi.fn(), stop: vi.fn() }

vi.mock('@/services/queries/openProblems', () => ({ useOpenProblems: () => draft, useKeepProblem: () => keep, useDropProblem: () => drop }))
vi.mock('./useOpenProblemsRun', () => ({ useOpenProblemsRun: () => run }))

const PAPER = { status: 'ready' } as Paper
const DRAFT: ProblemsDraft = {
  output_id: 'o1',
  created_at: '2026-12-08T10:00:00Z',
  lines: [
    { index: 0, text: 'Does recall hold on longer texts?', cites: [{ tag: 'N1', text: 'Claim: recall holds' }, { tag: 'R1', text: 'Not challenged: flat recall' }], state: 'offered', note_id: null },
    { index: 1, text: 'A kept question?', cites: [{ tag: 'M1', text: '(p.2) "an assumption"' }], state: 'kept', note_id: 'n1' },
    { index: 2, text: 'A dropped question?', cites: [{ tag: 'L1', text: 'Contradicts "Other": x' }], state: 'dropped', note_id: null },
  ],
}

const renderSection = () => render(<OpenProblemsSection paperId="p1" paper={PAPER} />)

beforeEach(() => {
  draft.data = DRAFT
  keep.mutate.mockReset()
  drop.mutate.mockReset()
  keep.error = null
  drop.error = null
  run.status = 'idle'
  run.problem = null
})

describe('OpenProblemsSection', () => {
  it('shows what each question rests on before Keep, and hides dropped lines', () => {
    renderSection()
    const input = screen.getByText('Not challenged: flat recall')
    const keepButton = screen.getByRole('button', { name: 'Keep: Does recall hold on longer texts?' })
    expect(input.compareDocumentPosition(keepButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('[N1]')).toBeTruthy()
    expect(screen.getByText('Kept as a note')).toBeTruthy()
    expect(screen.queryByText('A dropped question?')).toBeNull()
  })

  it('keeps and drops one line of the draft', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Keep: Does recall hold on longer texts?' }))
    expect(keep.mutate).toHaveBeenCalledWith({ outputId: 'o1', index: 0 }, expect.anything())
    expect(drop.reset).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Drop: Does recall hold on longer texts?' }))
    expect(drop.mutate).toHaveBeenCalledWith({ outputId: 'o1', index: 0 }, expect.anything())
  })

  it('says a failed keep plainly', () => {
    keep.error = new ApiError('boom', 500, {})
    renderSection()
    expect(screen.getByRole('alert').textContent).toBe("The open problem couldn't be kept. Try again.")
  })

  it('offers the first draft and shows the run refusal', () => {
    draft.data = null
    run.status = 'error'
    run.problem = 'Keep a nugget, or run a rebuild check that finds Not challenged or Missing lines, to draft open problems.'
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Draft open problems' }))
    expect(run.start).toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('Keep a nugget')
  })

  it('asks before sending to a remote model', () => {
    run.status = 'confirm'
    run.host = 'api.example.com'
    renderSection()
    expect(screen.getByText('Your nuggets, marks and checks go to api.example.com. Draft open problems?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Send and draft' }))
    expect(run.confirm).toHaveBeenCalled()
  })
})
