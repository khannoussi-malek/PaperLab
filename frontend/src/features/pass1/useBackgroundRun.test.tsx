// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readingPlanApi } from '@/services/api/readingPlan'
import { useBackgroundRun } from './useBackgroundRun'

vi.mock('@/services/queries', () => ({
  useChatModels: () => ({ data: [{ id: 'm1', is_default: true }, { id: 'm2', is_default: false }] }),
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

describe('useBackgroundRun', () => {
  it('a 409 remote_model_needs_confirm asks first, and confirm() resends with confirm_remote', async () => {
    const spy = vi.spyOn(readingPlanApi, 'runBackground').mockResolvedValue(refusal('remote_model_needs_confirm'))
    const { result } = renderHook(() => useBackgroundRun('p1'), { wrapper })
    await act(() => result.current.start())
    expect(result.current).toMatchObject({ status: 'confirm', host: 'api.anthropic.com' })

    spy.mockResolvedValue(sse(['done', {}]))
    await act(() => result.current.confirm())
    expect(spy).toHaveBeenLastCalledWith('p1', 'm1', true, expect.anything())
    expect(result.current.status).toBe('done')
  })

  it('a done event refetches the reading plan; tokens are ignored', async () => {
    vi.spyOn(readingPlanApi, 'runBackground').mockResolvedValue(sse(['token', 'Assumes: x'], ['done', {}]))
    const refetch = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useBackgroundRun('p1'), { wrapper })
    await act(() => result.current.start())
    expect(result.current).toMatchObject({ status: 'done', problem: null })
    await waitFor(() => expect(refetch).toHaveBeenCalledWith({ queryKey: ['reading-plan', 'p1'] }))
  })

  it('an error event shows its message', async () => {
    vi.spyOn(readingPlanApi, 'runBackground').mockResolvedValue(sse(['error', { message: 'The model timed out.' }]))
    const { result } = renderHook(() => useBackgroundRun('p1'), { wrapper })
    await act(() => result.current.start())
    expect(result.current).toMatchObject({ status: 'error', problem: 'The model timed out.' })
  })

  it('a stream that ends without done shows the stopped text', async () => {
    vi.spyOn(readingPlanApi, 'runBackground').mockResolvedValue(sse(['token', 'Assumes: x']))
    const { result } = renderHook(() => useBackgroundRun('p1'), { wrapper })
    await act(() => result.current.start())
    expect(result.current).toMatchObject({ status: 'error', problem: 'Listing stopped before it finished.' })
  })

  it('a needs_full_text refusal uses the background wording', async () => {
    vi.spyOn(readingPlanApi, 'runBackground').mockResolvedValue(refusal('needs_full_text'))
    const { result } = renderHook(() => useBackgroundRun('p1'), { wrapper })
    await act(() => result.current.start())
    expect(result.current).toMatchObject({ status: 'error', problem: "Background needs the paper's full text." })
  })
})
