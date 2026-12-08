import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { sileo } from 'sileo'
import type { Plan, PlanItem, PlanPatch } from '@/entities'
import { readingPlanApi } from '@/services/api/readingPlan'

const planKey = (paperId: string) => ['reading-plan', paperId] as const

/** A paper's reading plan: its background and question items, in the order the server gives. */
export const usePlan = (paperId: string | undefined) =>
  useQuery({ queryKey: planKey(paperId ?? ''), queryFn: () => readingPlanApi.get(paperId!), enabled: !!paperId })

/** The pure step of a patch on the plan: an omitted field keeps its value; `mark: null` clears the mark. */
export function applyPlanPatch(plan: Plan, itemId: string, body: PlanPatch): Plan {
  const items = plan.items.map((item): PlanItem => {
    if (item.id !== itemId) return item
    return {
      ...item,
      mark: body.mark !== undefined ? body.mark : item.mark,
      state: body.state ?? item.state,
      text: body.text ?? item.text,
      done: body.done ?? item.done,
    }
  })
  return { ...plan, items }
}

/** Marks, keeps, edits or ticks one item. The change shows at once and is rolled back, with a toast, if the server refuses. */
export function usePatchPlanItem(paperId: string) {
  const client = useQueryClient()
  const key = planKey(paperId)
  return useMutation({
    mutationFn: ({ itemId, body }: { itemId: string; body: PlanPatch }) => readingPlanApi.patch(itemId, body),
    onMutate: async ({ itemId, body }) => {
      await client.cancelQueries({ queryKey: key })
      const previous = client.getQueryData<Plan>(key)
      if (previous) client.setQueryData<Plan>(key, applyPlanPatch(previous, itemId, body))
      return { previous }
    },
    onError: (_error, _vars, context) => {
      client.setQueryData(key, context?.previous)
      sileo.error({ title: "Couldn't save the change" })
    },
    onSettled: () => invalidatePlan(client, paperId),
  })
}

/** Adds the reader's question; the plan refetches so the new item shows with its server id. */
export function useAddQuestion(paperId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (text: string) => readingPlanApi.addQuestion(paperId, text),
    onSuccess: () => invalidatePlan(client, paperId),
  })
}

/** Removes one item at once; rolled back with a toast if the server refuses. */
export function useDeletePlanItem(paperId: string) {
  const client = useQueryClient()
  const key = planKey(paperId)
  return useMutation({
    mutationFn: (itemId: string) => readingPlanApi.remove(itemId),
    onMutate: async (itemId) => {
      await client.cancelQueries({ queryKey: key })
      const previous = client.getQueryData<Plan>(key)
      if (previous) client.setQueryData<Plan>(key, { ...previous, items: previous.items.filter((item) => item.id !== itemId) })
      return { previous }
    },
    onError: (_error, _itemId, context) => {
      client.setQueryData(key, context?.previous)
      sileo.error({ title: "Couldn't remove the item" })
    },
    onSettled: () => invalidatePlan(client, paperId),
  })
}

/** Refetches a paper's plan: after a background run ends, stops or fails. */
export const invalidatePlan = (client: QueryClient, paperId: string) => client.invalidateQueries({ queryKey: planKey(paperId) })
