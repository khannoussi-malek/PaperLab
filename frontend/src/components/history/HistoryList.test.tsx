// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'

import { expect, it, vi } from 'vitest'
import type { HistoryItem } from '@/entities/history'
import { HistoryList } from './HistoryList'

const item = (over: Partial<HistoryItem>): HistoryItem => ({
  id: 'h1', at: '2026-10-14T12:00:00Z', who: null, is_me: true, made_by: 'person', accepted_ai: null,
  kind: 'decision.first', workspace: null, status: 'relevant', reason: null, note: null, text: null, source: null,
  before_history: false, ...over,
})

const rows = () => within(screen.getByRole('region', { name: 'History' })).getAllByRole('listitem')

it('lists items as given, newest first, each with its date', () => {
  render(<HistoryList items={[
    item({ id: 'a', at: '2026-10-15T12:00:00Z', status: 'maybe' }),
    item({ id: 'b', at: '2026-10-14T12:00:00Z', status: 'relevant' }),
  ]} />)
  expect(rows().map((li) => li.textContent)).toEqual([
    expect.stringMatching(/^.*You marked it maybe$/),
    expect.stringMatching(/^.*You marked it relevant$/),
  ])
  expect(within(rows()[0]).getByText(/2026|Oct|Jan|Dec/).closest('time')).toHaveAttribute('dateTime', '2026-10-15T12:00:00Z')
})

it('puts what came before history was kept under its own heading', () => {
  render(<HistoryList items={[
    item({ id: 'a' }),
    item({ id: 'b', at: null, before_history: true, status: 'not_relevant', reason: 'duplicate' }),
  ]} />)
  const heading = screen.getByRole('heading', { name: 'Before history was kept' })
  expect(heading.compareDocumentPosition(rows()[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(rows()[1].textContent).toBe('You marked it not relevant: duplicate')
})

it("shows a note's words as plain text", () => {
  const { container } = render(<HistoryList items={[
    item({ kind: 'note.created', status: null, text: '<img src=x onerror="alert(1)">' }),
  ]} />)
  expect(screen.getByText('<img src=x onerror="alert(1)">')).toBeInTheDocument()
  expect(container.querySelector('img')).toBeNull()
})

it('keeps an erased note line, marked as erased, with no quote', () => {
  const { container } = render(<HistoryList items={[item({ kind: 'note.edited', status: null, text: null })]} />)
  expect(rows()[0].textContent).toContain('You edited a note (text erased)')
  expect(container.querySelector('blockquote')).toBeNull()
})

it('shows the words of a long note in three lines until it is expanded', async () => {
  const long = 'word '.repeat(80)
  render(<HistoryList items={[item({ kind: 'note.created', status: null, text: long })]} />)
  expect(screen.getByText(long.trim())).toHaveClass('line-clamp-3')
  fireEvent.click(screen.getByRole('button', { name: 'Show full note' }))
  expect(screen.getByText(long.trim())).not.toHaveClass('line-clamp-3')
})

it('shows the first 20 lines, then all of them on request', async () => {
  const items = Array.from({ length: 25 }, (_, i) => item({ id: `i${i}` }))
  render(<HistoryList items={items} />)
  expect(rows()).toHaveLength(20)
  fireEvent.click(screen.getByRole('button', { name: 'Show all (25)' }))
  expect(rows()).toHaveLength(25)
})

it('says so when there is nothing', () => {
  render(<HistoryList items={[]} />)
  expect(screen.getByText('Nothing recorded yet.')).toBeInTheDocument()
})

it('shows loading, then an error with a retry', async () => {
  const onRetry = vi.fn()
  const { rerender } = render(<HistoryList items={[]} loading />)
  expect(screen.getByText('Loading history…')).toBeInTheDocument()
  rerender(<HistoryList items={[]} error onRetry={onRetry} />)
  expect(screen.getByText('Could not load the history.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(onRetry).toHaveBeenCalled()
})
