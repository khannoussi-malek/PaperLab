// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { OutsidePick, Reference } from '@/entities'
import { OutsideSection } from './OutsideSection'

const reference = (id: string, title: string) =>
  ({
    id, title, authors: [], year: null, venue: null, doi: null, arxiv_id: null, openalex_id: null, s2_id: null,
    cited_by_count: null, has_pdf: false, cocitation: 1, paper_id: null, paper_has_pdf: null, position: 0,
    queued_at: null, touches: null,
  }) as Reference

const renderSection = (picks: OutsidePick[]) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OutsideSection picks={picks} />
    </QueryClientProvider>,
  )

test('each outside pick says why it is there', () => {
  renderSection([
    { reference: reference('r1', 'A famous far work'), why: 'far' },
    { reference: reference('r2', 'A random work'), why: 'random' },
  ])
  const section = screen.getByRole('region', { name: 'Outside your notes' })
  const [far, random] = within(section).getAllByRole('listitem')
  expect(within(far).getByText('Well cited, far from your notes')).toBeInTheDocument()
  expect(within(far).getByText('A famous far work')).toBeInTheDocument()
  expect(within(random).getByText('Picked at random')).toBeInTheDocument()
})

test('no picks, no section', () => {
  renderSection([])
  expect(screen.queryByRole('region', { name: 'Outside your notes' })).toBeNull()
})
