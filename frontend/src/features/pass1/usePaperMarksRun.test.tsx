// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MarksOut, PaperMark } from '@/entities'
import { marksApi } from '@/services/api/marks'
import { usePaperMarksRun } from './usePaperMarksRun'

vi.mock('@/services/queries', () => ({
  useChatModels: () => ({ data: [{ id: 'm1', is_default: true }, { id: 'm2', is_default: false }] }),
}))

const sse = (...events: [string, unknown][]) =>
  new Response(events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  })
const refusal = (detail: string) => Response.json({ detail, host: 'api.anthropic.com' }, { status: 409 })
const MARK: PaperMark = {
  id: 'k1',
  category: 'claim',
  quote: 'The model reaches 90 percent accuracy on the benchmark.',
  page: 3,
  bbox: [[0, 0, 10, 10]],
  chunk_id: 'c1',
  section_chunk_id: 's1',
  state: 'suggested',
  recoloured: false,
}
const LIST: MarksOut = { marks: [], sections: [] }

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>

beforeEach(() => {
  client = new QueryClient()
  client.setQueryData(['paper-marks', 'p1'], LIST)
  localStorage.clear()
})
afterEach(() => vi.restoreAllMocks())

describe('usePaperMarksRun', () => {
  it('progress, then a mark appends to the list, then done refetches', async () => {
    vi.spyOn(marksApi, 'run').mockResolvedValue(
      sse(
        ['progress', { done: 1, total: 2, section_chunk_id: 's1', cut: true }],
        ['mark', MARK],
        ['progress', { done: 2, total: 2, section_chunk_id: 's2', cut: false }],
        ['done', { kept: 1, dropped: 0 }],
      ),
    )
    const refetch = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => usePaperMarksRun('p1'), { wrapper })
    await act(() => result.current.start())
    expect(result.current).toMatchObject({ status: 'done', progress: { done: 2, total: 2 }, problem: null })
    expect(client.getQueryData<MarksOut>(['paper-marks', 'p1'])).toMatchObject({
      marks: [MARK],
      sections: [
        { chunk_id: 's1', cut: true },
        { chunk_id: 's2', cut: false },
      ],
    })
    await waitFor(() => expect(refetch).toHaveBeenCalledWith({ queryKey: ['paper-marks', 'p1'] }))
  })

  it('a 409 remote_model_needs_confirm asks first, and confirm() resends for that model', async () => {
    const spy = vi.spyOn(marksApi, 'run').mockResolvedValue(refusal('remote_model_needs_confirm'))
    const { result } = renderHook(() => usePaperMarksRun('p1'), { wrapper })
    await act(() => result.current.start())
    expect(result.current).toMatchObject({ status: 'confirm', host: 'api.anthropic.com' })
    spy.mockResolvedValue(sse(['done', { kept: 0, dropped: 0 }]))
    await act(() => result.current.confirm())
    expect(spy).toHaveBeenLastCalledWith('p1', 'm1', true, expect.anything())
    expect(result.current.status).toBe('done')
  })

  it('stop aborts the stream and refetches the list', async () => {
    const spy = vi.spyOn(marksApi, 'run').mockResolvedValue(new Response(new ReadableStream({ start() {} })))
    const refetch = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => usePaperMarksRun('p1'), { wrapper })
    act(() => {
      void result.current.start()
    })
    await waitFor(() => expect(result.current.status).toBe('running'))
    act(() => result.current.stop())
    const signal = spy.mock.calls[0][3] as AbortSignal
    expect(signal.aborted).toBe(true)
    expect(result.current.status).toBe('idle')
    expect(refetch).toHaveBeenCalledWith({ queryKey: ['paper-marks', 'p1'] })
  })
})
