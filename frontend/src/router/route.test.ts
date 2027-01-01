import { describe, expect, it } from 'vitest'
import {
  noteReaderOrigin,
  readerBackHref,
  chartHref,
  chartsHref,
  chunkHref,
  connectClaudeHref,
  datasetHref,
  editChartHref,
  graphHref,
  newChartHref,
  noteHref,
  notesHref,
  pageHref,
  parseRoute,
  readerHref,
  referencesHref,
  regionHref,
  samePage,
  settingsHref,
  settingsSectionHref,
  setupHref,
  manuscriptHref,
  workspaceHref,
} from './route'

const id = '1f0e7570-3249-4d59-aa5c-8f9a03c2b70a'
const other = '9b2d4c1e-7f3a-4e55-8c21-0d6b5a4f3e21'

describe('parseRoute', () => {
  it('opens the reader for a paper id, on the Notes tab by default', () => {
    expect(parseRoute(readerHref(id))).toEqual({ name: 'reader', paperId: id, tab: 'notes', target: null })
  })

  it('keeps the Chat tab in the hash', () => {
    expect(readerHref(id, 'chat')).toBe(`#/papers/${id}?tab=chat`)
    expect(parseRoute(readerHref(id, 'chat'))).toEqual({ name: 'reader', paperId: id, tab: 'chat', target: null })
  })

  it('keeps the Similar and References tabs in the hash', () => {
    expect(readerHref(id, 'similar')).toBe(`#/papers/${id}?tab=similar`)
    expect(parseRoute(readerHref(id, 'similar'))).toEqual({ name: 'reader', paperId: id, tab: 'similar', target: null })
    expect(readerHref(id, 'references')).toBe(`#/papers/${id}?tab=references`)
    expect(parseRoute(readerHref(id, 'references'))).toEqual({ name: 'reader', paperId: id, tab: 'references', target: null })
  })

  it('opens an old Lens link on First pass, where the section briefs now live', () => {
    expect(parseRoute(`#/papers/${id}?tab=lens`)).toEqual({ name: 'reader', paperId: id, tab: 'pass1', target: null })
  })

  it('keeps the Third pass tab in the hash', () => {
    expect(readerHref(id, 'pass3')).toBe(`#/papers/${id}?tab=pass3`)
    expect(parseRoute(readerHref(id, 'pass3'))).toEqual({ name: 'reader', paperId: id, tab: 'pass3', target: null })
  })

  it('treats an unknown tab as Notes', () => {
    expect(parseRoute(`#/papers/${id}?tab=graph`)).toEqual({ name: 'reader', paperId: id, tab: 'notes', target: null })
  })

  it('reads a chunk target with its page, for the reader to flash once', () => {
    expect(chunkHref(id, other, 3)).toBe(`#/papers/${id}?chunk=${other}&page=3`)
    expect(parseRoute(chunkHref(id, other, 3))).toEqual({
      name: 'reader',
      paperId: id,
      tab: 'notes',
      target: { kind: 'chunk', id: other, page: 3 },
    })
  })

  it('reads a note target, for the reader to focus once', () => {
    expect(noteHref(id, other)).toBe(`#/papers/${id}?note=${other}`)
    expect(parseRoute(noteHref(id, other))).toEqual({
      name: 'reader',
      paperId: id,
      tab: 'notes',
      target: { kind: 'note', id: other },
    })
  })

  it('ignores a target with a malformed id, or a chunk without a page', () => {
    const reader = { name: 'reader', paperId: id, tab: 'notes', target: null }
    expect(parseRoute(`#/papers/${id}?note=not-an-id`)).toEqual(reader)
    expect(parseRoute(`#/papers/${id}?chunk=${other}`)).toEqual(reader)
    expect(parseRoute(`#/papers/${id}?chunk=${other}&page=0`)).toEqual(reader)
  })

  it('opens a workspace on its Papers tab by default, and keeps another tab in the hash', () => {
    expect(workspaceHref(id)).toBe(`#/workspaces/${id}`)
    expect(parseRoute(workspaceHref(id))).toEqual({ name: 'workspace', workspaceId: id, tab: 'papers', runId: null, tags: [], match: 'any' })
    expect(workspaceHref(id, 'chat')).toBe(`#/workspaces/${id}?tab=chat`)
    expect(parseRoute(workspaceHref(id, 'notes'))).toEqual({ name: 'workspace', workspaceId: id, tab: 'notes', runId: null, tags: [], match: 'any' })
    expect(parseRoute(`#/workspaces/${id}?tab=graph`)).toEqual({ name: 'workspace', workspaceId: id, tab: 'papers', runId: null, tags: [], match: 'any' })
  })

  it('keeps match=all with no tags selected', () => {
    expect(workspaceHref(id, 'papers', null, { tags: [], match: 'all' })).toBe(`#/workspaces/${id}?match=all`)
    expect(parseRoute(workspaceHref(id, 'papers', null, { tags: [], match: 'all' }))).toMatchObject({ tags: [], match: 'all' })
    expect(workspaceHref(id, 'papers', null, { tags: [], match: 'any' })).toBe(`#/workspaces/${id}`)
  })

  it('workspaceHref builds a search tab url', () => {
    expect(workspaceHref(id, 'search')).toBe(`#/workspaces/${id}?tab=search`)
    expect(parseRoute(workspaceHref(id, 'search'))).toEqual({ name: 'workspace', workspaceId: id, tab: 'search', runId: null, tags: [], match: 'any' })
  })

  it('workspaceHref builds an acquisition tab url', () => {
    expect(workspaceHref(id, 'acquisition')).toBe(`#/workspaces/${id}?tab=acquisition`)
    expect(parseRoute(workspaceHref(id, 'acquisition'))).toEqual({
      name: 'workspace', workspaceId: id, tab: 'acquisition', runId: null, tags: [], match: 'any',
    })
  })

  it('workspaceHref builds a screening tab url', () => {
    expect(workspaceHref(id, 'screening')).toBe(`#/workspaces/${id}?tab=screening`)
    expect(parseRoute(workspaceHref(id, 'screening'))).toEqual({
      name: 'workspace', workspaceId: id, tab: 'screening', runId: null, tags: [], match: 'any',
    })
  })

  it('workspaceHref builds a prisma tab url', () => {
    expect(workspaceHref(id, 'prisma')).toBe(`#/workspaces/${id}?tab=prisma`)
    expect(parseRoute(workspaceHref(id, 'prisma'))).toEqual({
      name: 'workspace', workspaceId: id, tab: 'prisma', runId: null, tags: [], match: 'any',
    })
  })

  it('workspaceHref builds a reading tab url', () => {
    expect(workspaceHref(id, 'reading')).toBe(`#/workspaces/${id}?tab=reading`)
    expect(parseRoute(workspaceHref(id, 'reading'))).toEqual({
      name: 'workspace', workspaceId: id, tab: 'reading', runId: null, tags: [], match: 'any',
    })
    expect(parseRoute(`#/workspaces/${id}?tab=reading`)).toEqual({
      name: 'workspace', workspaceId: id, tab: 'reading', runId: null, tags: [], match: 'any',
    })
  })

  it('workspaceHref round-trips an active run id (I1), so a reload on the Search tab keeps it', () => {
    expect(workspaceHref(id, 'search', other)).toBe(`#/workspaces/${id}?tab=search&run=${other}`)
    expect(parseRoute(workspaceHref(id, 'search', other))).toEqual({
      name: 'workspace', workspaceId: id, tab: 'search', runId: other, tags: [], match: 'any',
    })
  })

  it('ignores a malformed run id in the hash', () => {
    expect(parseRoute(`#/workspaces/${id}?tab=search&run=not-a-real-id`)).toEqual({
      name: 'workspace', workspaceId: id, tab: 'search', runId: null, tags: [], match: 'any',
    })
  })

  it('keeps the Data tab in the hash', () => {
    expect(readerHref(id, 'data')).toBe(`#/papers/${id}?tab=data`)
    expect(parseRoute(readerHref(id, 'data'))).toEqual({ name: 'reader', paperId: id, tab: 'data', target: null })
  })

  it('reads a region target (a page and its rects) for the reader to flash once, on the Data tab', () => {
    const rects: [number, number, number, number][] = [
      [72, 100, 90, 110.5],
      [72, 112, 90, 122],
    ]
    expect(regionHref(id, 7, rects)).toBe(`#/papers/${id}?tab=data&page=7&rects=72,100,90,110.5;72,112,90,122`)
    expect(parseRoute(regionHref(id, 7, rects))).toEqual({
      name: 'reader',
      paperId: id,
      tab: 'data',
      target: { kind: 'region', id: '7:72,100,90,110.5;72,112,90,122', page: 7, rects },
    })
  })

  it('ignores a region target with a malformed rect or no page', () => {
    const data = { name: 'reader', paperId: id, tab: 'data', target: null }
    expect(parseRoute(`#/papers/${id}?tab=data&page=7&rects=72,100,90`)).toEqual(data)
    expect(parseRoute(`#/papers/${id}?tab=data&page=7&rects=72,100,x,110`)).toEqual(data)
    expect(parseRoute(`#/papers/${id}?tab=data&rects=72,100,90,110`)).toEqual(data)
  })

  it('opens the charts page, a chart, the chart builder (new or editing) and a dataset', () => {
    expect([chartsHref, chartHref(id), editChartHref(id), newChartHref(), newChartHref(other), datasetHref(other)]).toEqual([
      '#/charts',
      `#/charts/${id}`,
      `#/charts/${id}/edit`,
      '#/charts/new',
      `#/charts/new?dataset=${other}`,
      `#/datasets/${other}`,
    ])
    expect(parseRoute(chartsHref)).toEqual({ name: 'charts' })
    expect(parseRoute(chartHref(id))).toEqual({ name: 'chart', chartId: id })
    expect(parseRoute(editChartHref(id))).toEqual({ name: 'chart-builder', chartId: id, datasetId: null })
    expect(parseRoute(newChartHref())).toEqual({ name: 'chart-builder', chartId: null, datasetId: null })
    expect(parseRoute(newChartHref(other))).toEqual({ name: 'chart-builder', chartId: null, datasetId: other })
    expect(parseRoute(`#/charts/new?dataset=nope`)).toEqual({ name: 'chart-builder', chartId: null, datasetId: null })
    expect(parseRoute(datasetHref(other))).toEqual({ name: 'dataset', datasetId: other, focus: null })
  })

  it('falls back to the library for anything else', () => {
    expect(parseRoute('')).toEqual({ name: 'library' })
    expect(parseRoute('#/')).toEqual({ name: 'library' })
    expect(parseRoute('#/papers/not-an-id')).toEqual({ name: 'library' })
    expect(parseRoute('#/workspaces/not-an-id')).toEqual({ name: 'library' })
    expect(parseRoute('#/charts/not-an-id')).toEqual({ name: 'library' })
    expect(parseRoute('#/datasets/not-an-id')).toEqual({ name: 'library' })
  })

  it('opens a dataset focused on one cell, and ignores a half or broken focus', () => {
    const focus = { rowId: id, columnId: other }
    expect(datasetHref(other, focus)).toBe(`#/datasets/${other}?row=${id}&column=${other}`)
    expect(parseRoute(datasetHref(other, focus))).toEqual({ name: 'dataset', datasetId: other, focus })
    expect(parseRoute(`#/datasets/${other}?row=${id}`)).toEqual({ name: 'dataset', datasetId: other, focus: null })
    expect(parseRoute(`#/datasets/${other}?row=nope&column=${other}`)).toEqual({ name: 'dataset', datasetId: other, focus: null })
  })

  it('opens the settings page, and nothing under it', () => {
    expect(settingsHref).toBe('#/settings')
    expect(parseRoute(settingsHref)).toEqual({ name: 'settings', section: 'models' })
    expect(parseRoute('#/settings/sources')).toEqual({ name: 'settings', section: 'sources' })
    expect(parseRoute(settingsSectionHref('desktop'))).toEqual({ name: 'settings', section: 'desktop' })
    expect(parseRoute('#/settings/voice')).toEqual({ name: 'settings', section: 'voice' })
    expect(parseRoute(settingsSectionHref('profile'))).toEqual({ name: 'settings', section: 'profile' })
    expect(parseRoute('#/settings/skills')).toEqual({ name: 'settings', section: 'skills' })
    // An unknown or misspelt section still opens Settings, on its first section.
    expect(parseRoute('#/settings/nonsense')).toEqual({ name: 'settings', section: 'models' })
    expect(parseRoute('#/settings/models/extra')).toEqual({ name: 'library' })
  })

  it('opens the Connect Claude page, and nothing under it', () => {
    expect(connectClaudeHref).toBe('#/connect-claude')
    expect(parseRoute(connectClaudeHref)).toEqual({ name: 'connect-claude' })
    expect(parseRoute('#/connect-claude/macos')).toEqual({ name: 'library' })
  })

  it('opens the graph page, and nothing under it', () => {
    expect(graphHref).toBe('#/graph')
    expect(parseRoute(graphHref)).toEqual({ name: 'graph' })
    expect(parseRoute('#/graph/focus')).toEqual({ name: 'library' })
  })

  it('opens the first-run setup', () => {
    expect(setupHref).toBe('#/setup')
    expect(parseRoute(setupHref)).toEqual({ name: 'setup' })
  })

  it('opens the Notes page on every note, one paper or no paper, and ignores any other filter', () => {
    expect([notesHref(), notesHref(id), notesHref('none')]).toEqual(['#/notes', `#/notes?paper=${id}`, '#/notes?paper=none'])
    expect(parseRoute(notesHref())).toEqual({ name: 'notes', paper: null })
    expect(parseRoute(notesHref(id))).toEqual({ name: 'notes', paper: id })
    expect(parseRoute(notesHref('none'))).toEqual({ name: 'notes', paper: 'none' })
    expect(parseRoute('#/notes?paper=bogus')).toEqual({ name: 'notes', paper: null })
    expect(parseRoute('#/notesX')).toEqual({ name: 'library' })
  })

  it('opens the References page on the whole library or one workspace', () => {
    expect([referencesHref(), referencesHref(id)]).toEqual(['#/references', `#/references?workspace=${id}`])
    expect(parseRoute(referencesHref())).toEqual({ name: 'references', workspaceId: null })
    expect(parseRoute(referencesHref(id))).toEqual({ name: 'references', workspaceId: id })
    expect(parseRoute('#/references?workspace=bogus')).toEqual({ name: 'references', workspaceId: null })
  })
})

describe('samePage', () => {
  const at = (hash: string) => `http://localhost:5180/${hash}`

  it('is true when only the tab or a target changes, so the view swaps its panel without a page cross-fade', () => {
    expect(samePage(at(readerHref(id)), at(readerHref(id, 'chat')))).toBe(true)
    expect(samePage(at(readerHref(id, 'chat')), at(noteHref(id, other)))).toBe(true)
    expect(samePage(at(workspaceHref(id)), at(workspaceHref(id, 'notes')))).toBe(true)
  })

  it('is false for another page, another paper, or a chart opened for editing', () => {
    expect(samePage(at('#/'), at(readerHref(id)))).toBe(false)
    expect(samePage(at(readerHref(id)), at(readerHref(other)))).toBe(false)
    expect(samePage(at(chartHref(id)), at(editChartHref(id)))).toBe(false)
  })
})

describe('workspace tags in the URL', () => {
  const tagged = (tags: string[], match: 'any' | 'all' = 'any') => ({ tags, match })

  it('round-trips names with commas, spaces, slashes and percents, only on the papers tab', () => {
    const tags = ['a,b', 'RQ1/RQ2 %x', 'plain']
    const href = workspaceHref(id, 'papers', null, { tags, match: 'all' })
    expect(href).toBe(`#/workspaces/${id}?tags=a%252Cb%2CRQ1%252FRQ2%2520%2525x%2Cplain&match=all`)
    expect(parseRoute(href)).toEqual({ name: 'workspace', workspaceId: id, tab: 'papers', runId: null, ...tagged(tags, 'all') })
  })

  it('writes nothing when empty or off the papers tab, and defaults match to any', () => {
    expect(workspaceHref(id, 'papers', null, tagged([], 'any'))).toBe(`#/workspaces/${id}`)
    expect(workspaceHref(id, 'notes', null, tagged(['x']))).toBe(`#/workspaces/${id}?tab=notes`)
    expect(parseRoute(`#/workspaces/${id}?tags=x&match=bogus`)).toMatchObject({ tags: ['x'], match: 'any' })
  })
})

describe('manuscript routes', () => {
  const mid = '11111111-2222-3333-4444-555555555555'
  it('parses #/manuscripts/<id>?file=sections/intro.tex', () => {
    expect(parseRoute(`#/manuscripts/${mid}?file=sections/intro.tex`)).toEqual({ name: 'manuscript', manuscriptId: mid, file: 'sections/intro.tex', line: null })
    expect(parseRoute(`#/manuscripts/${mid}`)).toEqual({ name: 'manuscript', manuscriptId: mid, file: null, line: null })
  })
  it('manuscriptHref round-trips', () => {
    expect(manuscriptHref(mid)).toBe(`#/manuscripts/${mid}`)
    for (const file of ['main.tex', 'sections/my intro&1.tex']) {
      expect(parseRoute(manuscriptHref(mid, file))).toEqual({ name: 'manuscript', manuscriptId: mid, file, line: null })
    }
  })
  it('carries a line: ?file=…&line=12', () => {
    expect(manuscriptHref(mid, 'sections/a.tex', 12)).toBe(`#/manuscripts/${mid}?file=sections%2Fa.tex&line=12`)
    expect(parseRoute(manuscriptHref(mid, 'sections/a.tex', 12))).toEqual({ name: 'manuscript', manuscriptId: mid, file: 'sections/a.tex', line: 12 })
    expect(parseRoute(`#/manuscripts/${mid}?file=a.tex&line=zero`)).toMatchObject({ line: null })
  })
  it('workspace ?tab=write is allowed', () => {
    const id = '11111111-2222-3333-4444-666666666666'
    expect(parseRoute(workspaceHref(id, 'write'))).toMatchObject({ name: 'workspace', tab: 'write' })
  })
})

describe('pageHref', () => {
  it('opens the reader at a page, with no passage to flash', () => {
    expect(pageHref(id, 4)).toBe(`#/papers/${id}?page=4`)
    expect(parseRoute(pageHref(id, 4))).toEqual({ name: 'reader', paperId: id, tab: 'notes', target: { kind: 'page', id: 'page:4', page: 4 } })
  })

  it('a page that is not a positive whole number opens the paper with no target', () => {
    expect(parseRoute(`#/papers/${id}?page=0`)).toEqual({ name: 'reader', paperId: id, tab: 'notes', target: null })
  })
})

describe('readerBackHref', () => {
  const paper = '#/papers/11111111-1111-4111-8111-111111111111'
  const other = '#/papers/22222222-2222-4222-8222-222222222222?tab=chat'
  const workspace = '#/workspaces/33333333-3333-4333-8333-333333333333?tab=screening'

  it('is the page the reader was opened from, kept while the reader jumps between papers; else the Library', () => {
    expect(readerBackHref()).toBe('#/') // opened from outside: nothing came before it
    noteReaderOrigin(workspace, paper)
    expect(readerBackHref()).toBe(workspace)
    noteReaderOrigin(paper, other) // a citation jump inside the reader
    expect(readerBackHref()).toBe(workspace)
    noteReaderOrigin(other, '#/notes')
    noteReaderOrigin('#/notes', paper)
    expect(readerBackHref()).toBe('#/notes')
  })
})
