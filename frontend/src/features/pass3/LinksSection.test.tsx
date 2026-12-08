// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinkCandidate, LinksDraft, Paper, TypedLink } from '@/entities'
import { ApiError } from '@/services/api'
import { LinksSection } from './LinksSection'

const candidates: { data: LinkCandidate[] | undefined; isError: boolean } = { data: undefined, isError: false }
const draft: { data: LinksDraft | null | undefined } = { data: undefined }
const typed: { data: TypedLink[] | undefined } = { data: undefined }
const keep = { mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null as Error | null }
const drop = { mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null as Error | null }
const run = { status: 'idle', host: null as string | null, problem: null, start: vi.fn(), confirm: vi.fn(), stop: vi.fn() }
const runFor = vi.fn()

vi.mock('@/services/queries/linksDraft', () => ({
  useLinkCandidates: () => candidates,
  useLinksDraft: () => draft,
  useTypedLinks: () => typed,
  useKeepLink: () => keep,
  useDropLink: () => drop,
}))
vi.mock('./useLinksRun', () => ({ useLinksRun: (_paperId: string, otherId: string) => (runFor(otherId), run) }))

const PAPER = { has_pdf: true, status: 'ready' } as Paper
const DRAFT: LinksDraft = {
  output_id: 'o1',
  created_at: '2026-12-08T10:00:00Z',
  other_id: 'p3',
  other_title: 'Reader paper',
  lines: [
    { index: 0, kind: 'contradicts', text: 'recall on long texts', a_quote: 'keeps recall stable', b_quote: 'loses recall steadily', state: 'offered', link_id: null },
    { index: 1, kind: 'agrees', text: 'a kept link', a_quote: 'quote a1', b_quote: 'quote b1', state: 'kept', link_id: 'l1' },
    { index: 2, kind: 'extends', text: 'a dropped link', a_quote: 'quote a2', b_quote: 'quote b2', state: 'dropped', link_id: null },
  ],
}

const renderSection = () => render(<LinksSection paperId="p1" paper={PAPER} />)

beforeEach(() => {
  candidates.data = [
    { id: 'p2', title: 'Linked paper', year: 2020, linked: true },
    { id: 'p3', title: 'Reader paper', year: null, linked: false },
  ]
  candidates.isError = false
  draft.data = DRAFT
  typed.data = []
  keep.mutate.mockReset()
  drop.mutate.mockReset()
  keep.error = null
  drop.error = null
  run.status = 'idle'
  runFor.mockReset()
})

describe('LinksSection', () => {
  it('shows both quotes before Keep, under their papers', () => {
    renderSection()
    const otherQuote = screen.getByText('loses recall steadily')
    const keepButton = screen.getByRole('button', { name: 'Keep: recall on long texts' })
    expect(screen.getByText('keeps recall stable')).toBeTruthy()
    expect(otherQuote.compareDocumentPosition(keepButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByText('Reader paper:').length).toBeGreaterThan(0)
    expect(screen.getByText('Kept as a link')).toBeTruthy()
    expect(screen.queryByText('a dropped link')).toBeNull()
  })

  it('keeps and drops one line of the draft', () => {
    renderSection()
    fireEvent.click(screen.getByRole('button', { name: 'Keep: recall on long texts' }))
    expect(keep.mutate).toHaveBeenCalledWith({ outputId: 'o1', index: 0 }, expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'Drop: recall on long texts' }))
    expect(drop.mutate).toHaveBeenCalledWith({ outputId: 'o1', index: 0 }, expect.anything())
  })

  it('says to edit in the Graph when the pair already has a typed link', () => {
    keep.error = new ApiError('link_exists', 409, { detail: 'link_exists' })
    renderSection()
    expect(screen.getByRole('alert').textContent).toBe('These papers already have a typed link, under Kept links. Remove it in the Graph to keep this one.')
  })

  it('says another failure plainly', () => {
    keep.error = new ApiError('boom', 500, {})
    renderSection()
    expect(screen.getByRole('alert').textContent).toBe("The link couldn't be kept. Try again.")
  })

  it('lists linked papers as such and compares with the draft paper first, then the one picked', () => {
    renderSection()
    expect(screen.getByRole('option', { name: 'Linked paper · linked' })).toBeTruthy()
    expect(runFor).toHaveBeenLastCalledWith('p3')
    fireEvent.change(screen.getByLabelText('Compare with'), { target: { value: 'p2' } })
    expect(runFor).toHaveBeenLastCalledWith('p2')
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }))
    expect(run.start).toHaveBeenCalled()
  })

  it('falls back to a listed paper when the one picked leaves the list', () => {
    const view = renderSection()
    fireEvent.change(screen.getByLabelText('Compare with'), { target: { value: 'p2' } })
    expect(runFor).toHaveBeenLastCalledWith('p2')
    candidates.data = candidates.data!.filter((c) => c.id !== 'p2')
    view.rerender(<LinksSection paperId="p1" paper={PAPER} />)
    expect(runFor).toHaveBeenLastCalledWith('p3')
  })

  it('says when the papers to compare with could not be loaded', () => {
    candidates.data = undefined
    candidates.isError = true
    renderSection()
    expect(screen.getByRole('alert').textContent).toBe("Your papers to compare with couldn't be loaded. Try again later.")
  })

  it('says how to get a paper to compare with when there is none', () => {
    candidates.data = []
    draft.data = null
    renderSection()
    expect(screen.getByText("Add another paper to one of this paper's workspaces, or link one in the Graph, to compare.")).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Compare' })).toBeNull()
  })

  it('lists kept links with their kind, the other paper and both quotes', () => {
    typed.data = [
      { link_id: 'l1', kind: 'extends', label: 'goes past', provenance: 'llm', other_id: 'p2', other_title: 'Linked paper', this_quote: 'our quote', other_quote: 'their quote' },
    ]
    renderSection()
    const list = screen.getByRole('list', { name: 'Kept links' })
    expect(list.textContent).toContain('Extends')
    expect(list.textContent).toContain('Linked paper')
    expect(list.textContent).toContain('our quote')
    expect(list.textContent).toContain('their quote')
  })
})
