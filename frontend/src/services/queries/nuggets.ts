import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { nuggetsApi } from '@/services/api/nuggets'
import { isConflict } from '@/services/api'
import { refreshNotes } from './notes'

const nuggetsKey = (paperId: string) => ['nuggets-draft', paperId] as const
type LineRef = { outputId: string; index: number }

/** A paper's newest nuggets draft, or null. */
export const useNuggets = (paperId: string | undefined) =>
  useQuery({ queryKey: nuggetsKey(paperId ?? ''), queryFn: () => nuggetsApi.get(paperId!), enabled: !!paperId })

/** Refetches a paper's nuggets draft: after a run ends, a keep or a drop. */
export const invalidateNuggets = (client: QueryClient, paperId: string) => client.invalidateQueries({ queryKey: nuggetsKey(paperId) })

/** Keeps one line as a Nugget note; the notes lists and the draft refetch. A stale draft refetches too, so its flag shows. */
export function useKeepNugget(paperId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ outputId, index }: LineRef) => nuggetsApi.keep(paperId, outputId, index),
    onSuccess: () => Promise.all([refreshNotes(client), invalidateNuggets(client, paperId)]),
    onError: (error) => {
      if (isConflict(error, 'draft_stale')) void invalidateNuggets(client, paperId)
    },
  })
}

/** Drops one line; the draft refetches. */
export function useDropNugget(paperId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ outputId, index }: LineRef) => nuggetsApi.drop(paperId, outputId, index),
    onSuccess: () => invalidateNuggets(client, paperId),
  })
}
