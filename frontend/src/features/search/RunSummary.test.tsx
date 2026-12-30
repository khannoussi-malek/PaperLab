// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { SearchRun } from '@/entities'
import { RunSummary } from '@/features/search/RunSummary'
import { api } from '@/services/api'

const base = {
  id: 'r1', query_text: 'Through citations from 12 of your papers', status: 'running', sources_json: ['openalex'],
  started_at: '2026-12-17T10:00:00Z', stopped_at: null, can_continue: false, sources_left: [], paused_sources: [],
  failed_sources: [], source_results: [], warnings: [], outcome: 'running', per_source_raw_count: {},
} as unknown as SearchRun

test('a citation search shows its state without batch counts', () => {
  render(<RunSummary workspaceId="w1" run={{ ...base, stats_json: { graph: { seeds: 12 } } }} onChangeRun={vi.fn()} />)
  expect(screen.getByText(/Through citations from 12 of your papers/).parentElement?.textContent).not.toMatch(/batch/)
})

test('a failed citation search says why', () => {
  render(<RunSummary workspaceId="w1" run={{ ...base, status: 'failed', stats_json: { graph: { seeds: 12, error: 'HTTP 503' } } }} onChangeRun={vi.fn()} />)
  expect(screen.getByRole('alert')).toHaveTextContent("OpenAlex couldn't help: HTTP 503")
})

test('a keyword search still shows its last batch', () => {
  render(<RunSummary workspaceId="w1" run={{ ...base, query_text: 'bert', stats_json: { last_batch_new_hits: 4 } }} onChangeRun={vi.fn()} />)
  expect(screen.getByText(/4 new in last batch/)).toBeInTheDocument()
})

test('open details check your own papers again once the search ends', async () => {
  const asked = vi.spyOn(api, 'knownPapers')
    .mockResolvedValueOnce({ total: 6, found: 1, missed: [{ id: 'p1', title: 'Missed' }] })
    .mockResolvedValueOnce({ total: 6, found: 6, missed: [] })
  const client = new QueryClient()
  const page = (status: string) => (
    <QueryClientProvider client={client}>
      <RunSummary workspaceId="w1" run={{ ...base, status } as SearchRun} onChangeRun={vi.fn()} />
    </QueryClientProvider>
  )
  const { rerender } = render(page('running'))
  expect(asked).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Details' }))
  expect(await screen.findByText(/include 1 of the 6/)).toBeInTheDocument()
  rerender(page('exhausted'))
  await waitFor(() => expect(screen.getByText(/include all 6/)).toBeInTheDocument())
  asked.mockRestore()
})
