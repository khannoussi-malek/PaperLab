import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { DraftC } from '@/entities'
import { fiveCsDraftApi } from '@/services/api/fiveCsDraft'
import { isConflict } from '@/services/api'
import { refreshNotes } from './notes'

const draftKey = (paperId: string) => ['five-cs-draft', paperId] as const

/** A paper's newest five Cs draft, or null. */
export const useFiveCsDraft = (paperId: string | undefined) =>
  useQuery({ queryKey: draftKey(paperId ?? ''), queryFn: () => fiveCsDraftApi.get(paperId!), enabled: !!paperId })

/** Refetches a paper's draft: after a run ends, or when a save finds it stale. */
export const invalidateFiveCsDraft = (client: QueryClient, paperId: string) =>
  client.invalidateQueries({ queryKey: draftKey(paperId) })

/** Saves the kept Cs as a note; the notes lists and the draft refetch. A stale draft refetches too, so its flag shows. */
export function useSaveDraftNote(paperId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ outputId, keep }: { outputId: string; keep: DraftC[] }) => fiveCsDraftApi.saveNote(paperId, outputId, keep),
    onSuccess: () => Promise.all([refreshNotes(client), invalidateFiveCsDraft(client, paperId)]),
    onError: (error) => {
      if (isConflict(error, 'draft_stale')) void invalidateFiveCsDraft(client, paperId)
    },
  })
}
