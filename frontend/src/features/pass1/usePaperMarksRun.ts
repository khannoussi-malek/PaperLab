import { useQueryClient } from '@tanstack/react-query'
import type { MarkProgress, PaperMark } from '@/entities'
import { marksApi } from '@/services/api/marks'
import { appendRunMark, invalidatePaperMarks, noteRunSection } from '@/services/queries/marks'
import { REFUSALS, useStreamRun, type StreamRun } from '@/lib/useStreamRun'

export type MarkRunStatus = 'idle' | 'confirm' | 'running' | 'done' | 'error'

export type MarkRun = StreamRun<{ progress: { done: number; total: number } | null }>

const STOPPED = 'Marking stopped before it finished.'
// The 409s a run answers before it streams, on top of the shared ones; anything else shows the server's detail.
const MARK_REFUSALS: Record<string, string> = {
  ...REFUSALS,
  needs_full_text: "Marks need the paper's full text.",
  no_sections: 'No sections found in this paper.',
  already_running: 'Marking is already running for this paper.',
}

/**
 * Runs the paper's marks with the remembered chat model and follows the SSE stream, as useQuizStream does. `mark` events
 * add to the list as they arrive; a run that ends, fails or is stopped refetches the list.
 */
export function usePaperMarksRun(paperId: string) {
  const client = useQueryClient()
  return useStreamRun({
    idle: { progress: null as { done: number; total: number } | null },
    send: (modelId, confirmRemote, signal) => marksApi.run(paperId, modelId, confirmRemote, signal),
    refresh: () => void invalidatePaperMarks(client, paperId),
    refusals: MARK_REFUSALS,
    stopped: STOPPED,
    onEvent: (event, data, set) => {
      if (event === 'progress') {
        const p = JSON.parse(data) as MarkProgress
        set((s) => ({ ...s, progress: { done: p.done, total: p.total } }))
        noteRunSection(client, paperId, p.section_chunk_id, p.cut)
      } else if (event === 'mark') {
        appendRunMark(client, paperId, JSON.parse(data) as PaperMark)
      } else if (event === 'done') {
        return 'done'
      } else if (event === 'error') {
        return 'error'
      }
    },
  })
}
