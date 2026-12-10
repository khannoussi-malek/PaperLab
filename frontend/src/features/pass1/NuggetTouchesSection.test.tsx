// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { PaperTouch } from '@/entities'
import { NuggetTouchesSection } from './NuggetTouchesSection'

const touches = vi.hoisted(() => ({ data: [] as PaperTouch[] | undefined }))
vi.mock('@/services/queries/nuggets', () => ({ useNuggetTouches: () => touches }))

test('each touch links to the nugget and to the page of this paper that comes closest', () => {
  touches.data = [{ note_id: 'n1', paper_id: 'other', text: 'Retrieval beats size…', page: 7 }]
  render(<NuggetTouchesSection paperId="this" />)
  const section = screen.getByRole('region', { name: 'Touches your nuggets' })
  expect(within(section).getByRole('link', { name: 'Retrieval beats size…' })).toHaveAttribute('href', '#/papers/other?note=n1')
  expect(within(section).getByRole('link', { name: 'closest on p. 7' })).toHaveAttribute('href', '#/papers/this?page=7')
})

test('no touches, or not loaded yet: no section', () => {
  touches.data = []
  const { rerender } = render(<NuggetTouchesSection paperId="this" />)
  expect(screen.queryByRole('region')).toBeNull()
  touches.data = undefined
  rerender(<NuggetTouchesSection paperId="this" />)
  expect(screen.queryByRole('region')).toBeNull()
})
