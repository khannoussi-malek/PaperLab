// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { marksApi } from '@/services/api/marks'
import { nuggetsApi } from '@/services/api/nuggets'
import { ApiError } from '@/services/api'
import { usePatchMark } from './marks'
import { useDropNugget, useKeepNugget } from './nuggets'

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
const draftKey = { queryKey: ['nuggets-draft', 'p1'] }

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
})
afterEach(() => vi.restoreAllMocks())

describe('useKeepNugget', () => {
  it('keeps one line, then refetches the notes and the draft', async () => {
    const keep = vi.spyOn(nuggetsApi, 'keep').mockResolvedValue({ id: 'n1' } as never)
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useKeepNugget('p1'), { wrapper })

    await act(() => result.current.mutateAsync({ outputId: 'o1', index: 2 }))

    expect(keep).toHaveBeenCalledWith('p1', 'o1', 2)
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith(draftKey))
    expect(invalidate).toHaveBeenCalledWith({ predicate: expect.any(Function) })
  })

  it('a stale draft refetches, so its flag shows', async () => {
    vi.spyOn(nuggetsApi, 'keep').mockRejectedValue(new ApiError('draft_stale', 409, { detail: 'draft_stale' }))
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useKeepNugget('p1'), { wrapper })

    await act(() => result.current.mutateAsync({ outputId: 'o1', index: 0 }).catch(() => undefined))

    expect(invalidate).toHaveBeenCalledWith(draftKey)
  })
})

describe('useDropNugget', () => {
  it('any refusal refetches the draft, so a line kept elsewhere shows as kept', async () => {
    vi.spyOn(nuggetsApi, 'drop').mockRejectedValue(new ApiError('line_kept', 409, { detail: 'line_kept' }))
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useDropNugget('p1'), { wrapper })

    await act(() => result.current.mutateAsync({ outputId: 'o1', index: 0 }).catch(() => undefined))

    expect(invalidate).toHaveBeenCalledWith(draftKey)
  })
})

describe('usePatchMark', () => {
  it('a mark change refetches the nuggets draft too, so a line resting on it shows stale before Keep', async () => {
    vi.spyOn(marksApi, 'patch').mockResolvedValue({} as never)
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => usePatchMark('p1'), { wrapper })

    await act(() => result.current.mutateAsync({ markId: 'm1', body: { state: 'dropped' } }))

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith(draftKey))
  })
})
