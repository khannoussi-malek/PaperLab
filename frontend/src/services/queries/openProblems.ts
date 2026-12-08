import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { openProblemsApi } from '@/services/api/openProblems'
import { refreshNotes } from './notes'

const problemsKey = (paperId: string) => ['open-problems-draft', paperId] as const
type LineRef = { outputId: string; index: number }

/** A paper's newest open-problems draft, or null. */
export const useOpenProblems = (paperId: string) =>
  useQuery({ queryKey: problemsKey(paperId), queryFn: () => openProblemsApi.get(paperId) })

/** Refetches a paper's open-problems draft: after a run ends, a keep or a drop. */
export const invalidateOpenProblems = (client: QueryClient, paperId: string) =>
  client.invalidateQueries({ queryKey: problemsKey(paperId) })

/** Keeps one line as a Future work note; the notes lists and the draft refetch. A refusal refetches the draft. */
export function useKeepProblem(paperId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ outputId, index }: LineRef) => openProblemsApi.keep(paperId, outputId, index),
    onSuccess: () => Promise.all([refreshNotes(client), invalidateOpenProblems(client, paperId)]),
    onError: () => invalidateOpenProblems(client, paperId),
  })
}

/** Drops one line; the draft refetches, after a refusal too. */
export function useDropProblem(paperId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ outputId, index }: LineRef) => openProblemsApi.drop(paperId, outputId, index),
    onSettled: () => invalidateOpenProblems(client, paperId),
  })
}
