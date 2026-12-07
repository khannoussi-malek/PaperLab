import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from '@/services/api'
import { refreshNotes } from './notes'

// Every key starts with ['papers', paperId], like services/queries/core.ts's keys, so Re-index refreshes them.
const keys = {
  quiz: (paperId: string) => ['papers', paperId, 'quiz'] as const,
  reads: (paperId: string) => ['papers', paperId, 'section-reads'] as const,
}

/** Every section with its rounds (the Quiz tab). */
export const useQuiz = (paperId: string) => useQuery({ queryKey: keys.quiz(paperId), queryFn: () => api.listQuiz(paperId) })

/** The chunk ids of the sections the reader has ticked as read. */
export const useSectionReads = (paperId: string) =>
  useQuery({ queryKey: keys.reads(paperId), queryFn: () => api.sectionReads(paperId).then((reads) => reads.chunk_ids) })

/** Ticks or unticks a section. The tick shows at once and is rolled back if the server refuses it. */
export function useSetSectionRead(paperId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ chunkId, read }: { chunkId: string; read: boolean }) => api.setSectionRead(paperId, chunkId, read),
    onMutate: async ({ chunkId, read }) => {
      await client.cancelQueries({ queryKey: keys.reads(paperId) })
      const previous = client.getQueryData<string[]>(keys.reads(paperId))
      const others = (previous ?? []).filter((id) => id !== chunkId)
      client.setQueryData<string[]>(keys.reads(paperId), read ? [...others, chunkId] : others)
      return { previous }
    },
    onError: (_error, _vars, context) => client.setQueryData(keys.reads(paperId), context?.previous),
    onSettled: () => client.invalidateQueries({ queryKey: keys.reads(paperId) }),
  })
}

/** Saves a section's answered rounds as a Q&A note; the quiz and the note lists refetch. */
export function useSaveQuizNote(paperId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (chunkId: string) => api.saveQuizNote(paperId, chunkId),
    onSuccess: () => {
      void invalidateQuiz(client, paperId)
      return refreshNotes(client)
    },
  })
}

const invalidateQuiz = (client: QueryClient, paperId: string) => client.invalidateQueries({ queryKey: keys.quiz(paperId) })

/** For the quiz streams, which aren't queries: refetch the quiz once a question or check is saved. */
export function useInvalidateQuiz(paperId: string) {
  const client = useQueryClient()
  return () => invalidateQuiz(client, paperId)
}
