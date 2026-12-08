// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { sileo } from 'sileo'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Plan, PlanItem } from '@/entities'
import { usePatchPlanItem } from './readingPlan'

const ITEM: PlanItem = {
  id: 'i1',
  paper_id: 'p1',
  kind: 'background',
  text: 'Attention replaces recurrence.',
  provenance: 'llm',
  state: 'suggested',
  mark: null,
  done: false,
  ref: null,
  created_at: '2026-12-08T00:00:00Z',
}
const PLAN: Plan = { items: [ITEM], has_references: false }

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  client.setQueryData(['reading-plan', 'p1'], PLAN)
})
afterEach(() => vi.restoreAllMocks())

describe('usePatchPlanItem', () => {
  it('applies the mark at once, then rolls back with a toast when the server answers 422', async () => {
    let respond!: (response: Response) => void
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise((resolve) => (respond = resolve)))
    const toast = vi.spyOn(sileo, 'error')
    const { result } = renderHook(() => usePatchPlanItem('p1'), { wrapper })

    act(() => result.current.mutate({ itemId: 'i1', body: { mark: 'known' } }))
    await waitFor(() => expect(client.getQueryData<Plan>(['reading-plan', 'p1'])!.items[0].mark).toBe('known'))

    await act(async () => respond(Response.json({ detail: 'mark_invalid' }, { status: 422 })))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(client.getQueryData<Plan>(['reading-plan', 'p1'])!.items[0].mark).toBeNull()
    expect(toast).toHaveBeenCalled()
  })
})
