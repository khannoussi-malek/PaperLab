// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { RankedHits } from '@/entities'
import { RankNotes, SortSelect } from '@/features/search/RankSortBar'

const ranked = (over = {}) => ({
  items: [], trained: true, total_unscreened: 2710, streak: 12, threshold: 210, show_stop_hint: false, ...over,
})

const spotCheck = { pending: false, onStart: vi.fn(), onLeave: vi.fn() }

describe('RankSortBar', () => {
  it('switches between found order and most likely relevant first', () => {
    const onSortChange = vi.fn()
    render(<SortSelect sort="found" onSortChange={onSortChange} />)
    fireEvent.change(screen.getByLabelText('Sort results'), { target: { value: 'ranked' } })
    expect(onSortChange).toHaveBeenCalledWith('ranked')
  })

  it('explains the cold start before the ranking has learned anything', () => {
    render(<RankNotes sort="ranked" ranked={ranked({ trained: false })} />)
    expect(
      screen.getByText("Ranking learns once you've marked at least one hit relevant and one not relevant."),
    ).toBeInTheDocument()
  })

  it('says how many it is showing once trained', () => {
    const items = Array.from({ length: 200 }, (_, i) => ({ id: String(i) }))
    render(<RankNotes sort="ranked" ranked={ranked({ items }) as RankedHits} />)
    expect(screen.getByText('Showing the 200 most likely relevant of 2710 unscreened.')).toBeInTheDocument()
  })

  it('shows the stop hint as a quiet status, never a dialog', () => {
    render(<RankNotes sort="ranked" ranked={ranked({ streak: 210, show_stop_hint: true })} spotCheck={spotCheck} />)
    expect(screen.getByRole('status')).toHaveTextContent(
      'Your last 210 decisions were all not relevant. You have very likely found at least 95% of this workspace\'s relevant papers.',
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('says how far a long streak still is from showing it, and offers the random check meanwhile', () => {
    render(<RankNotes sort="ranked" ranked={ranked({ streak: 50, threshold: 1210 })} spotCheck={spotCheck} />)
    expect(screen.getByRole('status')).toHaveTextContent(
      "Your last 50 decisions were all not relevant. 1,160 more in a row would show you've very likely found 95% of this workspace's relevant papers.",
    )
    expect(screen.getByRole('button', { name: 'Check 5 at random' })).toBeInTheDocument()
  })

  it.each([{ streak: 49 }, { streak: 60, trained: false }])('says nothing about stopping after a short streak or before it has learned: %o', (over) => {
    render(<RankNotes sort="ranked" ranked={ranked({ threshold: 1210, ...over })} spotCheck={spotCheck} />)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('takes no space when there is nothing to say', () => {
    const { container } = render(<RankNotes sort="found" ranked={ranked({ show_stop_hint: true })} unrated={3} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('offers the AI score order, and a Score filter with it', () => {
    const onSortChange = vi.fn()
    const onMinRelevanceChange = vi.fn()
    const select = (sort: 'found' | 'ai' | 'ranked', minRelevance: number | null = null) => (
      <SortSelect sort={sort} onSortChange={onSortChange} minRelevance={minRelevance} onMinRelevanceChange={onMinRelevanceChange} />
    )
    const { rerender } = render(select('found'))
    expect(screen.queryByLabelText('Score ≥')).toBeNull()
    fireEvent.change(screen.getByLabelText('Sort results'), { target: { value: 'ai' } })
    expect(onSortChange).toHaveBeenCalledWith('ai')
    rerender(select('ai'))
    fireEvent.change(screen.getByLabelText('Score ≥'), { target: { value: '4' } })
    expect(onMinRelevanceChange).toHaveBeenCalledWith(4)
    rerender(select('found', 4)) // a filter still at work is never hidden
    fireEvent.change(screen.getByLabelText('Score ≥'), { target: { value: '' } })
    expect(onMinRelevanceChange).toHaveBeenCalledWith(null)
    rerender(select('ranked', 4)) // where it does nothing
    expect(screen.queryByLabelText('Score ≥')).toBeNull()
  })
})
