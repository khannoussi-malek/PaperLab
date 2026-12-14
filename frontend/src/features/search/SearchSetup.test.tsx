// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { SearchTab } from '@/features/search/SearchTab'
import { api } from '@/services/api'

Element.prototype.scrollIntoView ??= () => {}

const savedRow = {
  id: 's1', workspace_id: 'ws-1', query: 'llm code review', sources: ['arxiv'], year_from: null, year_to: null,
  schedule: '0 2 * * *', timezone: 'Europe/Berlin', schedule_kind: 'daily', time: '02:00', weekday: null, enabled: true,
  last_run_at: null, next_run_at: '2026-10-14T00:00:00Z', last_run_id: null, last_run_status: null, last_error: null,
  created_at: '2026-10-01T00:00:00Z', seen_at: '2026-10-02T00:00:00Z', new_hits: 2,
}
const runRow = {
  id: 'run-1', query_text: 'sleep and memory', status: 'exhausted', started_at: '2026-09-24T12:00:00Z', stopped_at: null,
  sources_json: ['arxiv'], per_source_raw_count: {}, failed_sources: [], hit_count: 12, can_continue: false, sources_left: [], paused_sources: [],
}
const screening = {
  research_question: null, inclusion_criteria: null, exclusion_criteria: null, prescreen_after_scheduled_runs: false,
  auto_import_min_relevance: null, suggest_status: 'idle', suggest_done: 0, suggest_total: 0, suggest_error: null,
  model_label: 'Ollama · m', model_is_local: true, model_host: 'localhost',
}

function setup({ saved = [], runs = [], criteria = {} }: { saved?: object[]; runs?: object[]; criteria?: object } = {}) {
  vi.spyOn(api, 'listSavedSearches').mockResolvedValue(saved as never)
  const listRuns = vi.spyOn(api, 'listSearchRuns').mockResolvedValue(runs as never)
  vi.spyOn(api, 'screeningState').mockResolvedValue({ ...screening, ...criteria } as never)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const ui = (id: string) => <QueryClientProvider client={client}><SearchTab workspaceId={id} runId={null} onRunIdChange={vi.fn()} /></QueryClientProvider>
  const view = render(ui('ws-1'))
  return { client, listRuns, unmount: view.unmount, show: (id: string) => view.rerender(ui(id)) }
}
const summary = () => screen.getByText('Search setup', { selector: 'summary' })
const fold = () => summary().parentElement as HTMLDetailsElement
const inner = (title: string) => within(fold()).getByText((_, el) => el?.tagName === 'SUMMARY' && el.textContent!.startsWith(title)).parentElement as HTMLDetailsElement
const line = () => summary().textContent

beforeEach(() => {
  sessionStorage.clear()
  vi.spyOn(api, 'listSearchHits').mockResolvedValue({ items: [], next_cursor: null })
  vi.spyOn(api, 'paperSources').mockResolvedValue({ contact_email: null, pdf_recheck_enabled: true, sources: [] })
})
afterEach(() => vi.restoreAllMocks())

test('closed, the line says the state of each part, with new results as a badge', async () => {
  setup({ saved: [savedRow], runs: [runRow], criteria: { inclusion_criteria: 'RCTs' } })
  await waitFor(() => expect(line()).toBe('Search setup · 1 saved · 2 new results · 1 run · criteria set'))
  expect(fold().open).toBe(false)
  expect(within(summary()).getByText('2 new results').className).toContain('bg-primary/15')
  expect(inner('Screening criteria').querySelector('summary')!.textContent).toBe('Screening criteria · Set') // not "Not set"
})

test('a first visit opens it, and it closes by itself once there is a run', async () => {
  const { client, listRuns } = setup()
  await waitFor(() => expect(fold().open).toBe(true))
  expect(line()).toBe('Search setup · none saved · no runs · criteria not set')
  await new Promise((resolve) => setTimeout(resolve, 0)) // the browser's own toggle event must not count as a choice
  listRuns.mockResolvedValue([runRow] as never)
  await client.invalidateQueries()
  await waitFor(() => expect(fold().open).toBe(false))
})

test('a first visit where the reader opened a part stays open when a search is saved or run', async () => {
  const { client, listRuns } = setup()
  await waitFor(() => expect(fold().open).toBe(true))
  fireEvent.click(inner('Saved searches').querySelector('summary')!)
  await waitFor(() => expect(sessionStorage.getItem('paperlab:search-setup:ws-1:saved')).toBe('1'))
  vi.mocked(api.listSavedSearches).mockResolvedValue([savedRow] as never)
  listRuns.mockResolvedValue([runRow] as never)
  await client.invalidateQueries()
  await waitFor(() => expect(line()).toContain('1 saved'))
  expect(fold().open).toBe(true)
})

test('a part remembered open does not reopen a setup the reader closed', async () => {
  sessionStorage.setItem('paperlab:search-setup:ws-1:saved', '1')
  sessionStorage.setItem('paperlab:search-setup:ws-1:setup', '0')
  setup({ runs: [runRow] })
  await waitFor(() => expect(line()).toContain('1 run'))
  await new Promise((resolve) => setTimeout(resolve, 0)) // the open part's own toggle event
  expect(fold().open).toBe(false)
})

test('its folds come back as the reader left them, per workspace', async () => {
  const { unmount } = setup({ runs: [runRow] })
  await waitFor(() => expect(line()).toContain('1 run'))
  fireEvent.click(summary())
  fireEvent.click(inner('Saved searches').querySelector('summary')!)
  await waitFor(() => expect(inner('Saved searches').open).toBe(true))
  await waitFor(() => expect(sessionStorage.length).toBe(2))
  unmount()
  const { show } = setup({ runs: [runRow] })
  await waitFor(() => expect(inner('Saved searches').open).toBe(true))
  expect(fold().open).toBe(true)
  show('ws-2')
  await waitFor(() => expect(line()).toContain('1 run'))
  expect(fold().open).toBe(false)
})

test('typed but unsaved criteria show on the closed line', async () => {
  setup({ runs: [runRow] })
  fireEvent.change(await screen.findByLabelText('Research question'), { target: { value: 'Does sleep help?' } })
  expect(line()).toContain('criteria not saved')
})

test('Suggest stays outside the fold, and without criteria its button opens the criteria on the question', async () => {
  setup({ runs: [runRow] })
  const hint = await screen.findByRole('button', { name: 'Set up AI suggestions' })
  expect(fold().contains(hint)).toBe(false)
  fireEvent.click(hint)
  expect(fold().open).toBe(true)
  expect(inner('Screening criteria').open).toBe(true)
  expect(screen.getByLabelText('Research question')).toHaveFocus()
})

test('typing that ends where it started is not "not saved"', async () => {
  setup({ runs: [runRow] })
  const question = await screen.findByLabelText('Research question')
  fireEvent.change(question, { target: { value: 'D' } })
  fireEvent.change(question, { target: { value: '' } })
  expect(line()).toContain('criteria not set')
  expect(screen.getByRole('button', { name: 'Save criteria' })).toBeDisabled()
})

test('Suggest stays when the listed runs found nothing: older runs may hold results to screen', async () => {
  setup({ runs: [{ ...runRow, hit_count: 0 }], criteria: { inclusion_criteria: 'RCTs' } })
  expect(await screen.findByRole('button', { name: 'Suggest with AI' })).toBeInTheDocument()
})

test('before the first search there is nothing to suggest for', async () => {
  setup()
  await waitFor(() => expect(line()).toContain('no runs'))
  expect(screen.queryByRole('button', { name: /AI/ })).toBeNull()
})

test('a failed saved-search action opens the folds that hold its message', async () => {
  vi.spyOn(api, 'runSavedSearchNow').mockRejectedValue(new Error('boom'))
  setup({ saved: [savedRow], runs: [runRow] })
  await waitFor(() => expect(line()).toContain('1 run'))
  fireEvent.click(screen.getByRole('button', { name: 'Run now: llm code review' }))
  await waitFor(() => expect(fold().open).toBe(true))
  expect(inner('Saved searches').open).toBe(true)
})
