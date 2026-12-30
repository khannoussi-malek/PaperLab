// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { SearchRun } from '@/entities'
import { RunSummary } from '@/features/search/RunSummary'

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
