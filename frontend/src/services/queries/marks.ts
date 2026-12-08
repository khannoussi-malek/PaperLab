import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { sileo } from 'sileo'
import type { MarkPatch, MarksOut, PaperMark } from '@/entities'
import { marksApi } from '@/services/api/marks'
import { invalidateNuggets } from './nuggets'

const marksKey = (paperId: string) => ['paper-marks', paperId] as const

/** A paper's marks in reading order (dropped ones are never returned), and each section's cut flag. */
export const usePaperMarks = (paperId: string | undefined) =>
  useQuery({ queryKey: ['paper-marks', paperId], queryFn: () => marksApi.list(paperId!), enabled: !!paperId })

/** The pure step of a patch on the list: a drop takes the mark out, anything else edits it in place. */
export function applyMarkPatch(list: MarksOut, markId: string, body: MarkPatch): MarksOut {
  if (body.state === 'dropped') return { ...list, marks: list.marks.filter((mark) => mark.id !== markId) }
  const marks = list.marks.map((mark) => {
    if (mark.id !== markId) return mark
    // As the server does: any recolour keeps the mark and counts as the reader's own act.
    if (body.category != null) return { ...mark, category: body.category, state: 'kept' as const, recoloured: true }
    return { ...mark, state: body.state ?? mark.state }
  })
  return { ...list, marks }
}

/** Keep, drop or recolour one mark. The list changes at once and is rolled back, with a toast, if the server refuses. */
export function usePatchMark(paperId: string) {
  const client = useQueryClient()
  const key = marksKey(paperId)
  return useMutation({
    mutationFn: ({ markId, body }: { markId: string; body: MarkPatch }) => marksApi.patch(markId, body),
    onMutate: async ({ markId, body }) => {
      await client.cancelQueries({ queryKey: key })
      const previous = client.getQueryData<MarksOut>(key)
      if (previous) client.setQueryData<MarksOut>(key, applyMarkPatch(previous, markId, body))
      return { previous }
    },
    onError: (_error, _vars, context) => {
      client.setQueryData(key, context?.previous)
      sileo.error({ title: "Couldn't save the mark" })
    },
    // the nuggets draft flags a line whose mark is no longer kept: refetch it too, so the flag shows before Keep
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: key }), invalidateNuggets(client, paperId)]),
  })
}

/** Adds a mark the run stream just sent to the list, so it shows before the run ends. */
export function appendRunMark(client: QueryClient, paperId: string, mark: PaperMark): void {
  client.setQueryData<MarksOut>(marksKey(paperId), (list) => (list ? { ...list, marks: [...list.marks.filter((m) => m.id !== mark.id), mark] } : list))
}

/**
 * A run's progress event: the section's cut flag, and its old suggestions leave the list (the server replaced them; its
 * new marks follow as mark events). Kept marks stay.
 */
export function noteRunSection(client: QueryClient, paperId: string, chunkId: string, cut: boolean): void {
  client.setQueryData<MarksOut>(marksKey(paperId), (list) =>
    list
      ? {
          marks: list.marks.filter((m) => !(m.section_chunk_id === chunkId && m.state === 'suggested')),
          sections: [...list.sections.filter((s) => s.chunk_id !== chunkId), { chunk_id: chunkId, cut }],
        }
      : list,
  )
}

/** Refetches the list: after a run ends, stops or fails. */
export const invalidatePaperMarks = (client: QueryClient, paperId: string) => client.invalidateQueries({ queryKey: marksKey(paperId) })
