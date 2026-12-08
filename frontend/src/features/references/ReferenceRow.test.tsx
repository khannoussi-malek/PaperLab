// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Reference } from '@/entities'
import { ReferenceRow } from './ReferenceRow'

const reference = (over: Partial<Reference>) =>
  ({
    id: 'r1', title: 'A cited work', authors: [], year: null, venue: null, doi: null, arxiv_id: null, openalex_id: null,
    s2_id: null, cited_by_count: null, has_pdf: false, cocitation: 0, paper_id: null, paper_has_pdf: null, position: 0,
    queued_at: null, ...over,
  }) as Reference

const renderRow = (ref: Reference) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReferenceRow reference={ref} direction="cites" />
    </QueryClientProvider>,
  )

test('a reference touching a nugget links to that note', () => {
  renderRow(reference({ touches: { note_id: 'n1', paper_id: 'p1', text: 'Retrieval beats size…' } }))
  expect(screen.getByText(/Touches your nugget:/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Retrieval beats size…' })).toHaveAttribute('href', '#/papers/p1?note=n1')
})

test('a reference touching no nugget says nothing about it', () => {
  renderRow(reference({ touches: null }))
  expect(screen.queryByText(/Touches your nugget/)).toBeNull()
})
