import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { nuggetsApi } from '@/services/api/nuggets'
import { refreshNotes } from './notes'

const nuggetsKey = (paperId: string) => ['nuggets-draft', paperId] as const
type LineRef = { outputId: string; index: number }

/** A paper's newest nuggets draft, or null. */
export const useNuggets = (paperId: string | undefined) =>
  useQuery({ queryKey: nuggetsKey(paperId ?? ''), queryFn: () => nuggetsApi.get(paperId!), enabled: !!paperId })

/** Refetches a paper's nuggets draft: after a run ends, a keep or a drop. */
export const invalidateNuggets = (client: QueryClient, paperId: string) => client.invalidateQueries({ queryKey: nuggetsKey(paperId) })

/** Keeps one line as a Nugget note; the notes lists and the draft refetch. A refusal refetches the draft, so its state shows. */
export function useKeepNugget(paperId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ outputId, index }: LineRef) => nuggetsApi.keep(paperId, outputId, index),
    onSuccess: () => Promise.all([refreshNotes(client), invalidateNuggets(client, paperId)]),
    onError: () => invalidateNuggets(client, paperId), // a stale draft or a line settled elsewhere: show it as it is
  })
}

/** Drops one line; the draft refetches, after a refusal too. */
export function useDropNugget(paperId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ outputId, index }: LineRef) => nuggetsApi.drop(paperId, outputId, index),
    onSettled: () => invalidateNuggets(client, paperId),
  })
}

/** The reader's nuggets from other papers that this paper touches. Not invalidated on a keep: a new nugget is
 * embedded later by a worker job, so it shows the next time the tab mounts. */
export const useNuggetTouches = (paperId: string) =>
  useQuery({ queryKey: ['nugget-touches', paperId], queryFn: () => nuggetsApi.touches(paperId) })
