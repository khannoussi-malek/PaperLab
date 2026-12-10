// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { LaterWorkSection } from './LaterWorkSection'

const useLaterWork = vi.fn()
vi.mock('@/services/queries/laterWork', () => ({ useLaterWork: (id: string | undefined) => useLaterWork(id) }))

beforeEach(() => useLaterWork.mockReset())

test('each open problem links to its note and lists the close citing works with links out', () => {
  useLaterWork.mockReturnValue({
    data: [{
      note_id: 'n1', text: 'Does the gated memory hold up on long documents',
      works: [
        { id: 'r1', title: 'Gated memory on book-length text', year: 2027, doi: '10.5555/later', external_ids: {} },
        { id: 'r2', title: 'A second try', year: null, doi: null, external_ids: { semantic_scholar: 'abc' } },
      ],
    }],
  })
  render(<LaterWorkSection paperId="p1" />)
  const section = screen.getByRole('region', { name: 'Someone may have worked on this' })
  expect(within(section).getByRole('link', { name: 'Does the gated memory hold up on long documents' })).toHaveAttribute('href', '#/papers/p1?note=n1')
  expect(within(section).getByRole('link', { name: 'Gated memory on book-length text (2027)' })).toHaveAttribute('href', 'https://doi.org/10.5555/later')
  expect(within(section).getByRole('link', { name: 'A second try' })).toHaveAttribute('href', expect.stringContaining('abc'))
  expect(within(section).getByText(/Close, not confirmed/)).toBeInTheDocument()
})

test('hidden when no open problem has close later work', () => {
  useLaterWork.mockReturnValue({ data: [] })
  const { container } = render(<LaterWorkSection paperId="p1" />)
  expect(container).toBeEmptyDOMElement()
})
