// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import * as queries from '@/services/queries'
import { useStepCounts } from './useStepCounts'

const hit = (extra: object = {}) => ({ id: 'h', ...extra })

function mock(byStatus: Record<string, object[]>) {
  vi.spyOn(queries, 'useSearchHits').mockImplementation(((_ws: string, _s?: string, status?: string) => ({
    data: { pages: [{ items: byStatus[status ?? ''] ?? [], next_cursor: null }] },
    hasNextPage: false,
  })) as any)
}

function mockByDecision(byDecision: Record<string, object[]>, hasNextPage = false) {
  vi.spyOn(queries, 'useSearchHits').mockImplementation(((_ws: string, decision?: string, status?: string) => ({
    data: { pages: [{ items: status ? [] : (byDecision[decision ?? ''] ?? []), next_cursor: null }] },
    hasNextPage: !status && hasNextPage,
  })) as any)
}

afterEach(() => vi.restoreAllMocks())

test('papers saved without a PDF count as waiting for a PDF, never as pending verdicts', () => {
  mock({ failed: [hit()], awaiting_pdf: [hit(), hit()], imported: [hit()], manual: [] })
  const { result } = renderHook(() => useStepCounts('ws-1'))
  expect(result.current).toEqual({ acquisition: 3, screening: 1 })
})

test('the Search tab counts the results still to screen', () => {
  mockByDecision({ undecided: [hit(), hit(), hit()] })
  expect(renderHook(() => useStepCounts('ws-1')).result.current.search).toBe(3)
})

test('with nothing left to screen the Search tab has no count', () => {
  mockByDecision({ undecided: [] })
  expect(renderHook(() => useStepCounts('ws-1')).result.current.search).toBeUndefined()
})

test('with more results to load the Search count says "at least"', () => {
  mockByDecision({ undecided: [hit(), hit()] }, true)
  expect(renderHook(() => useStepCounts('ws-1')).result.current.search).toBe('2+')
})

test('a result decided since the list loaded no longer counts', () => {
  mockByDecision({ undecided: [hit(), hit({ stage1_status: 'relevant' })] })
  expect(renderHook(() => useStepCounts('ws-1')).result.current.search).toBe(1)
})
