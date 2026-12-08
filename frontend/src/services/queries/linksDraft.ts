import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { linksDraftApi } from '@/services/api/linksDraft'
import { keys } from './core'

const draftKey = (paperId: string) => ['links-draft', paperId] as const
const typedKey = (paperId: string) => ['typed-links', paperId] as const
type LineRef = { outputId: string; index: number }

/** Papers a paper can be compared with. */
export const useLinkCandidates = (paperId: string) =>
  useQuery({ queryKey: ['link-candidates', paperId], queryFn: () => linksDraftApi.candidates(paperId) })

/** A paper's newest links draft, or null. */
export const useLinksDraft = (paperId: string) => useQuery({ queryKey: draftKey(paperId), queryFn: () => linksDraftApi.get(paperId) })

/** A paper's typed links. */
export const useTypedLinks = (paperId: string) => useQuery({ queryKey: typedKey(paperId), queryFn: () => linksDraftApi.typed(paperId) })

/** Refetches a paper's links draft: after a run ends, a keep or a drop. */
export const invalidateLinksDraft = (client: QueryClient, paperId: string) => client.invalidateQueries({ queryKey: draftKey(paperId) })

/** Keeps one line as a typed link; the draft, the typed links and the graph refetch. A refusal refetches the draft. */
export function useKeepLink(paperId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ outputId, index }: LineRef) => linksDraftApi.keep(paperId, outputId, index),
    onSuccess: () =>
      Promise.all([
        invalidateLinksDraft(client, paperId),
        client.invalidateQueries({ queryKey: ['typed-links'] }), // the other paper's list too
        client.invalidateQueries({ queryKey: keys.graph }),
        client.invalidateQueries({ queryKey: ['link-candidates'] }), // the " · linked" marker
      ]),
    onError: () => invalidateLinksDraft(client, paperId),
  })
}

/** Drops one line; the draft refetches, after a refusal too. */
export function useDropLink(paperId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ outputId, index }: LineRef) => linksDraftApi.drop(paperId, outputId, index),
    onSettled: () => invalidateLinksDraft(client, paperId),
  })
}
