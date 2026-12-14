// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import type { SearchRun } from '@/entities'
import { SourceDetails, SourceTrouble } from '@/features/search/SourceResults'

afterEach(cleanup)

const run = (fields: object) => ({ status: 'exhausted', started_at: '2026-09-24T12:00:00Z', stats_json: {}, ...fields }) as SearchRun
const gaveUp = { source: 'semantic_scholar', state: 'gave_up', raw_count: 0, new_hits: 0, reason: 'Gave up after 6 failed attempts: HTTP 429 from api.semanticscholar.org' }
const keyWarning = {
  source: 'semantic_scholar',
  message: 'Semantic Scholar refuses most searches without an API key, so expect no results from it. A free key fixes this: Settings → Paper sources.',
}

test('a source that did not finish is named on one line that says results may be missing', () => {
  render(<SourceTrouble run={run({ outcome: 'partial', source_results: [{ source: 'arxiv', state: 'complete', raw_count: 3, new_hits: 3 }, gaveUp] })} />)
  expect(screen.getByRole('status')).toHaveTextContent(/^Semantic Scholar gave up\. Results may be missing\.$/)
})

test('a source that failed for want of a key says it once, with the button that fixes it', () => {
  render(<SourceTrouble run={run({ outcome: 'partial', warnings: [keyWarning], source_results: [gaveUp] })} />)
  const line = screen.getByRole('status') // one line, not a warning box and a failure line
  expect(line).toHaveTextContent('Semantic Scholar gave up. Results may be missing.')
  expect(within(line).getByRole('link', { name: 'Open Paper sources' })).toHaveAttribute('href', '#/settings/sources')
})

test('a warning on a source that has not failed shows in full, while the run is still running', () => {
  render(<SourceTrouble run={run({ status: 'running', outcome: 'running', warnings: [keyWarning] })} />)
  const line = screen.getByRole('status')
  expect(line).toHaveTextContent('Semantic Scholar refuses most searches without an API key, so expect no results from it. A free key fixes this.')
  expect(line).not.toHaveTextContent('Settings →')
  expect(within(line).getByRole('link', { name: 'Open Paper sources' })).toBeInTheDocument()
})

test('a partial run with no source to name still says so', () => {
  render(<SourceTrouble run={run({ outcome: 'partial', source_results: [{ source: 'core', state: 'disabled' }] })} />)
  expect(screen.getByRole('status')).toHaveTextContent('Not every source finished. Results may be missing.')
})

test('a finished run and a paused one have no trouble to report: Continue already says there is more', () => {
  const { container, rerender } = render(<SourceTrouble run={run({ outcome: 'complete', source_results: [{ source: 'arxiv', state: 'complete' }] })} />)
  expect(container.innerHTML).toBe('')
  rerender(<SourceTrouble run={run({ outcome: 'partial', paused_sources: ['arxiv'], sources_left: ['arxiv'], source_results: [{ source: 'arxiv', state: 'paused' }] })} />)
  expect(container.innerHTML).toBe('')
})

test('the details give the date, the raw count, full warnings, and each source with its counts and reason', () => {
  render(
    <SourceDetails
      run={run({
        outcome: 'partial', warnings: [keyWarning], paused_sources: ['arxiv'], sources_left: ['arxiv'],
        stats_json: { per_source_raw_count: { arxiv: 200, semantic_scholar: 0 } },
        source_results: [{ source: 'arxiv', state: 'paused', raw_count: 200, new_hits: 150, reason: 'Stopped at 200 results for this pass; Continue fetches more.' }, gaveUp],
      })}
    />,
  )
  const box = screen.getByRole('region', { name: 'Search details' })
  expect(box).toHaveTextContent('Run on Sep 24, 2026 · Paused at 200 results per source per pass; Continue fetches more from 1 source')
  expect(box).toHaveTextContent('200 found before duplicates merged')
  expect(within(box).getByRole('button', { name: 'How this differs from PRISMA' })).toBeInTheDocument()
  expect(box).toHaveTextContent('so expect no results from it')
  const rows = within(box).getAllByRole('listitem').map((row) => row.textContent)
  expect(rows[0]).toContain('arXiv: paused · 200 results, 150 new')
  expect(rows[1]).toContain('Semantic Scholar: gave up · 0 results, 0 new · Gave up after 6 failed attempts')
})
