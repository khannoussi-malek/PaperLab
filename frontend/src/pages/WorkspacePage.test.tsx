// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { workspaceHref, type WorkspaceTab } from '@/router/route'
import { WorkspacePage } from '@/pages/WorkspacePage'

const counts = vi.hoisted(() => ({ paper_count: 1, note_count: 0 }))
const seen = vi.hoisted(() => ({ reading: null as unknown, papers: null as unknown }))
type Rows = { items: { stage2_status?: string | null }[] }
const hits = vi.hoisted(() => ({
  byKey: {} as Record<string, { rows: { stage2_status?: string | null }[]; more?: boolean }>,
}))
vi.mock('@/services/queries', () => ({
  useSnowballNext: () => ({ data: [{}, {}, {}] }),
  useSavedSearches: () => ({ data: [] }),
  useWorkspace: () => ({ data: { name: 'W', ...counts }, error: null }),
  useSearchHits: (_w: string, stage1?: string, acq?: string) => {
    const entry = hits.byKey[`${stage1 ?? ''}/${acq ?? ''}`] ?? { rows: [] }
    return { data: { pages: [{ items: entry.rows } as Rows] }, hasNextPage: !!entry.more }
  },
}))
vi.mock('@/layout/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>, shellTitle: () => null }))
vi.mock('@/features/workspaces/WorkspacePapers', () => ({
  WorkspacePapers: (props: { onTagsChange: (t: string[], m: 'any' | 'all') => void }) => {
    seen.papers = props
    return <button onClick={() => props.onTagsChange(['rct'], 'all')}>pick</button>
  },
}))
vi.mock('@/features/search/ManualAcquisitionTab', () => ({ ManualAcquisitionTab: () => null }))
vi.mock('@/features/search/PrismaTab', () => ({ PrismaTab: () => null }))
vi.mock('@/features/search/ReadingQueueTab', () => ({ ReadingQueueTab: (props: unknown) => { seen.reading = props; return null } }))
vi.mock('@/features/search/ScreeningTab', () => ({ ScreeningTab: () => null }))
vi.mock('@/features/snowball-tree/SnowballTreeTab', () => ({ SnowballTreeTab: () => null }))
vi.mock('@/features/search/SearchTab', () => ({ SearchTab: () => null }))
vi.mock('@/features/evidence/EvidenceTab', () => ({ EvidenceTab: () => null }))
vi.mock('@/features/manuscripts/ManuscriptList', () => ({ ManuscriptList: () => null }))
vi.mock('@/features/workspaces/WorkspaceChat', () => ({ WorkspaceChat: () => null }))
vi.mock('@/features/workspaces/WorkspaceNotes', () => ({ WorkspaceNotes: () => null }))
vi.mock('@/features/workspaces/ExportCitationsMenu', () => ({ ExportCitationsMenu: () => null }))

afterEach(() => {
  cleanup()
  seen.reading = null
  seen.papers = null
  hits.byKey = {}
  vi.unstubAllGlobals()
  counts.paper_count = 1
  counts.note_count = 0
})

test('a tag change keeps the active search run in the URL', () => {
  const replace = vi.fn()
  vi.stubGlobal('location', { ...window.location, replace })
  const run = '11111111-1111-4111-8111-111111111111'
  render(<WorkspacePage workspaceId="w1" tab="papers" runId={run} tags={[]} match="any" />)
  fireEvent.click(screen.getByText('pick'))
  expect(replace.mock.calls[0][0]).toContain(`run=${run}`)
})

const namesIn = (list: string) =>
  within(screen.getByRole('tablist', { name: list })).getAllByRole('tab').map((tab) => (tab.getAttribute('aria-label') ?? tab.textContent ?? '').split(',')[0])
const page = (tab: WorkspaceTab = 'papers', runId: string | null = null) =>
  render(<WorkspacePage workspaceId="w1" tab={tab} runId={runId} tags={[]} match="any" />)

test('six tabs along the top; the five review steps sit in the Systematic review tab', () => {
  page()
  expect(namesIn('Workspace')).toEqual(['Papers', 'Notes', 'Chat', 'Evidence', 'Write', 'Systematic review'])
  expect(namesIn('Review steps')).toEqual(['Search & screen', 'Get PDFs', 'Full-text review', 'Reading list', 'PRISMA report'])
  expect(screen.getByRole('tab', { name: /^Search & screen, step 1 of 5/ }).querySelector('[data-step-number]')?.textContent).toBe('1')
})

test('the snowball tree is a view of step 1, with its count', () => {
  page('tree')
  expect(screen.getByRole('tab', { name: 'Systematic review' }).getAttribute('aria-selected')).toBe('true')
  expect(screen.getByRole('tab', { name: /^Search & screen/ }).getAttribute('aria-selected')).toBe('true')
  expect(namesIn('Step 1 view')).toEqual(['Results', 'Snowball tree'])
  expect(screen.getByRole('tab', { name: 'Snowball tree, 3 to snowball' }).getAttribute('aria-selected')).toBe('true')
})

test('step tabs are named for their step', () => {
  page()
  expect(screen.getByRole('tab', { name: /^Get PDFs, step 2 of 5/ })).toBeTruthy()
})

test('a badge shows its count and hides at zero', () => {
  counts.paper_count = 146
  page()
  expect(screen.getByRole('tab', { name: 'Papers, 146 papers' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Notes' })).toBeTruthy()
})

test('the step line describes the active step', () => {
  page('acquisition')
  expect(screen.getByText('Step 2 of 5. Relevant papers with no free PDF found. Get each one yourself and upload it.')).toBeTruthy()
})

test('Systematic review opens Search & screen first, then the step last shown', () => {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign, replace: vi.fn() })
  const view = page('papers')
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Systematic review' }))
  expect(assign).toHaveBeenLastCalledWith(workspaceHref('w1', 'search', null))
  view.rerender(<WorkspacePage workspaceId="w1" tab="prisma" runId={null} tags={[]} match="any" />)
  view.rerender(<WorkspacePage workspaceId="w1" tab="notes" runId={null} tags={[]} match="any" />)
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Systematic review' }))
  expect(assign).toHaveBeenLastCalledWith(workspaceHref('w1', 'prisma', null))
})

test('a step and the tree view are each a history entry of their own', () => {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign, replace: vi.fn() })
  page('search')
  fireEvent.mouseDown(screen.getByRole('tab', { name: /^Full-text review/ }))
  expect(assign).toHaveBeenLastCalledWith(workspaceHref('w1', 'screening', null))
  fireEvent.mouseDown(screen.getByRole('tab', { name: /^Snowball tree/ }))
  expect(assign).toHaveBeenLastCalledWith(workspaceHref('w1', 'tree', null))
})

test('a tab switch adds a history entry; a tag change replaces', () => {
  const assign = vi.fn()
  const replace = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign, replace })
  page('papers', 'r1')
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Notes' }))
  expect(assign).toHaveBeenCalledWith(workspaceHref('w1', 'notes', 'r1'))
  fireEvent.click(screen.getByText('pick'))
  expect(replace).toHaveBeenCalledTimes(1)
})

test('old deep links still open their tab', () => {
  page('reading', 'r1')
  expect(screen.getByRole('tab', { name: 'Reading list, step 4 of 5' }).getAttribute('aria-selected')).toBe('true')
})

test('old deep links pass run, tags and match through unchanged', () => {
  render(<WorkspacePage workspaceId="w1" tab="reading" runId="r1" tags={['a']} match="all" />)
  expect(seen.reading).toMatchObject({ runId: 'r1' })
  expect(seen.papers).toMatchObject({ tags: ['a'], match: 'all' })
})

const rows = (n: number, stage2: (string | null)[] = []) =>
  Array.from({ length: n }, (_, i) => ({ stage2_status: stage2[i] ?? null }))

test('Get PDFs badge counts the failed hits', () => {
  hits.byKey['/failed'] = { rows: rows(3) }
  page()
  expect(screen.getByRole('tab', { name: 'Get PDFs, step 2 of 5, 3 to fetch' })).toBeTruthy()
})

test('Full-text review counts only hits without a stage-2 verdict', () => {
  hits.byKey['relevant/imported'] = { rows: rows(3, ['include', null, null]) }
  page()
  expect(screen.getByRole('tab', { name: 'Full-text review, step 3 of 5, 2 to review' })).toBeTruthy()
})

test('a count is omitted while more pages remain', () => {
  hits.byKey['/failed'] = { rows: rows(3), more: true }
  hits.byKey['relevant/manual'] = { rows: rows(2), more: true }
  page()
  expect(screen.getByRole('tab', { name: 'Get PDFs, step 2 of 5' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Full-text review, step 3 of 5' })).toBeTruthy()
})

test('a zero count shows no badge', () => {
  page()
  expect(screen.getByRole('tab', { name: 'Get PDFs, step 2 of 5' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Full-text review, step 3 of 5' })).toBeTruthy()
})

test('the active tab scrolls into view on change', () => {
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  const view = page('papers')
  scroll.mockClear()
  view.rerender(<WorkspacePage workspaceId="w1" tab="reading" runId={null} tags={[]} match="any" />)
  expect(scroll).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' })
  expect(scroll.mock.contexts.map((tab) => (tab as HTMLElement).getAttribute('aria-label'))).toContainEqual(expect.stringMatching(/^Reading list/))
})

test('a browser whose scrollIntoView returns a promise (Chrome) does not break the page on leaving it', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  Element.prototype.scrollIntoView = (() => Promise.resolve()) as unknown as Element['scrollIntoView']
  const view = page('prisma')
  expect(() => view.rerender(<WorkspacePage workspaceId="w1" tab="search" runId={null} tags={[]} match="any" />)).not.toThrow()
  expect(error.mock.calls.filter(([message]) => String(message).includes('must not return anything besides a function'))).toEqual([])
  error.mockRestore()
})
