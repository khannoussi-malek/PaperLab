// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import type { SearchRun } from '@/entities'
import { SourceResults } from '@/features/search/SourceResults'

afterEach(cleanup)

const run = (fields: Partial<SearchRun>) => fields as SearchRun

test('a partial run says so and gives each source its state, counts and reason', () => {
  render(
    <SourceResults
      run={run({
        outcome: 'partial',
        source_results: [
          { source: 'arxiv', state: 'paused', raw_count: 200, new_hits: 150, reason: 'Stopped at 200 results for this pass; Continue fetches more.' },
          { source: 'semantic_scholar', state: 'gave_up', raw_count: 0, new_hits: 0, reason: 'Gave up after 6 failed attempts: HTTP 429 from api.semanticscholar.org' },
        ],
      })}
    />,
  )
  expect(screen.getByText(/Partial search/)).toBeTruthy()
  const rows = screen.getAllByRole('listitem').map((row) => row.textContent)
  expect(rows[0]).toContain('arXiv: paused · 200 results, 150 new')
  expect(rows[1]).toContain('Semantic Scholar: gave up · 0 results, 0 new · Gave up after 6 failed attempts')
})

test('a complete run says every source finished', () => {
  render(<SourceResults run={run({ outcome: 'complete', source_results: [{ source: 'arxiv', state: 'complete', raw_count: 3, new_hits: 3 }] })} />)
  expect(screen.getByText('Each source · 1 source, all finished')).toBeTruthy()
  expect(screen.queryByText(/Partial search/)).toBeNull()
})

test('a warning shows while the run is still running', () => {
  render(<SourceResults run={run({ outcome: 'running', warnings: [{ source: 'semantic_scholar', message: 'Semantic Scholar refuses most searches without an API key.' }] })} />)
  expect(screen.getByRole('status').textContent).toContain('without an API key')
})

test('a run with nothing to report shows nothing', () => {
  const { container } = render(<SourceResults run={run({ outcome: 'complete' })} />)
  expect(container.innerHTML).toBe('')
})

test('the per-source list folds away; partial and warnings stay outside the fold', () => {
  render(
    <SourceResults
      run={run({
        outcome: 'partial',
        warnings: [{ source: 'semantic_scholar', message: 'Semantic Scholar refuses most searches without an API key.' }],
        source_results: [{ source: 'arxiv', state: 'complete', raw_count: 3, new_hits: 3 }],
      })}
    />,
  )
  const details = screen.getByRole('list').closest('details')!
  expect(details.open).toBe(false)
  expect(details.querySelector('summary')!.textContent).toBe('Each source · 1 source')
  expect(details.contains(screen.getByText(/Partial search/))).toBe(false)
  expect(details.contains(screen.getByRole('status'))).toBe(false)
})

test('a source that did not finish is named in the fold line, and the fold opens by itself', () => {
  render(
    <SourceResults
      run={run({
        outcome: 'partial',
        source_results: [
          { source: 'arxiv', state: 'complete', raw_count: 3, new_hits: 3 },
          { source: 'semantic_scholar', state: 'gave_up', raw_count: 0, new_hits: 0, reason: 'HTTP 429' },
        ],
      })}
    />,
  )
  const details = screen.getByRole('list').closest('details')!
  expect(details.querySelector('summary')!.textContent).toBe('Each source · 2 sources · Semantic Scholar gave up')
  expect(details.open).toBe(true)
})

test('a missing-key warning is an alert with a link to Paper sources, not a typed path', () => {
  const message = 'Semantic Scholar refuses most searches without an API key, so expect no results from it. A free key fixes this: Settings → Paper sources.'
  render(<SourceResults run={run({ outcome: 'complete', warnings: [{ source: 'semantic_scholar', message }] })} />)
  const alert = screen.getByRole('status')
  expect(alert).toHaveTextContent('Semantic Scholar refuses most searches without an API key, so expect no results from it. A free key fixes this.')
  expect(alert).not.toHaveTextContent('Settings →')
  expect(within(alert).getByRole('link', { name: 'Open Paper sources' })).toHaveAttribute('href', '#/settings/sources')
})
