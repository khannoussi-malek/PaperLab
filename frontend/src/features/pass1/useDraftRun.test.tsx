// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fiveCsDraftApi } from '@/services/api/fiveCsDraft'
import { useDraftRun } from './useDraftRun'

vi.mock('@/services/queries', () => ({
  useChatModels: () => ({ data: [{ id: 'm1', is_default: true }] }),
}))

const sse = (...events: [string, unknown][]) =>
  new Response(events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  })
const refusal = (detail: string) => Response.json({ detail, host: 'api.anthropic.com' }, { status: 409 })

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>

beforeEach(() => {
  client = new QueryClient()
  localStorage.clear()
})
afterEach(() => vi.restoreAllMocks())

describe('useDraftRun', () => {
  it('a done event refetches the five Cs draft', async () => {
    vi.spyOn(fiveCsDraftApi, 'run').mockResolvedValue(sse(['sources', {}], ['token', 'Category: x [M1]'], ['done', {}]))
    const refetch = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useDraftRun('p1'), { wrapper })
    await act(() => result.current.start())
    expect(result.current).toMatchObject({ status: 'done', problem: null })
    await waitFor(() => expect(refetch).toHaveBeenCalledWith({ queryKey: ['five-cs-draft', 'p1'] }))
  })

  it('a 409 no_kept_marks shows the keep-three wording', async () => {
    vi.spyOn(fiveCsDraftApi, 'run').mockResolvedValue(refusal('no_kept_marks'))
    const { result } = renderHook(() => useDraftRun('p1'), { wrapper })
    await act(() => result.current.start())
    expect(result.current).toMatchObject({ status: 'error', problem: 'Keep at least 3 marks to draft the five Cs.' })
  })

  it('a stream that ends without done shows the stopped text', async () => {
    vi.spyOn(fiveCsDraftApi, 'run').mockResolvedValue(sse(['token', 'Category: x [M1]']))
    const { result } = renderHook(() => useDraftRun('p1'), { wrapper })
    await act(() => result.current.start())
    expect(result.current).toMatchObject({ status: 'error', problem: 'The draft stopped before it finished.' })
  })
})
