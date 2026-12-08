// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fiveCsDraftApi } from '@/services/api/fiveCsDraft'
import { useSaveDraftNote } from './fiveCsDraft'

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
})
afterEach(() => vi.restoreAllMocks())

describe('useSaveDraftNote', () => {
  it('sends only the kept Cs, then refetches the paper notes and the draft', async () => {
    const save = vi.spyOn(fiveCsDraftApi, 'saveNote').mockResolvedValue({ id: 'n1' } as never)
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useSaveDraftNote('p1'), { wrapper })

    await act(() => result.current.mutateAsync({ outputId: 'o1', keep: ['category', 'context'] }))

    expect(save).toHaveBeenCalledWith('p1', 'o1', ['category', 'context'])
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['five-cs-draft', 'p1'] }))
    expect(invalidate).toHaveBeenCalledWith({ predicate: expect.any(Function) })
  })
})
