// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import type { Workspace } from '@/entities'
import { readOpened, recentWorkspaces, recordOpened } from './recentWorkspaces'

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

/** Workspaces A, B, C… in the API's order (by name), created a day apart: A is the oldest. */
const many = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `w${i}`, name: String.fromCharCode(65 + i), created_at: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
  }) as Workspace)
const names = (list: Workspace[]) => list.map((w) => w.name).join('')
const later = Date.UTC(2026, 5, 1)

test.each([
  ['never opened: the six newest', 9, {}, null, 'DEFGHI'],
  ['an opened one takes the oldest place, and the order stays by name', 9, { w0: later }, null, 'AEFGHI'],
  ['the current one is always there, before anything is recorded', 9, {}, 'w1', 'BEFGHI'],
  ['an opened workspace that was deleted takes no place', 9, { gone: later }, null, 'DEFGHI'],
  ['seven show whole: folding one away would save nothing', 7, {}, null, 'ABCDEFG'],
  ['eight fold', 8, {}, null, 'CDEFGH'],
  ['none', 0, {}, null, ''],
])('%s', (_name, count, opened, activeId, expected) => {
  expect(names(recentWorkspaces(many(count), opened, activeId))).toBe(expected)
})

test('what was opened is remembered, the latest time winning', () => {
  recordOpened('w1', 5)
  recordOpened('w2', 6)
  expect(recordOpened('w1', 9)).toEqual({ w1: 9, w2: 6 })
  expect(readOpened()).toEqual({ w1: 9, w2: 6 })
})

test.each(['not json', 'null', '[1]', '{"w1":"yesterday"}'])('a broken record (%s) counts as nothing opened', (stored) => {
  localStorage.setItem('paperlab-workspaces-opened', stored)
  expect(readOpened()).toEqual({})
})

test('blocked storage remembers nothing but still answers', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
  expect(recordOpened('w1', 5)).toEqual({ w1: 5 })
})
