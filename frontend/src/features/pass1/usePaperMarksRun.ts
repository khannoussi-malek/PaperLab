import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { MarkProgress, PaperMark } from '@/entities'
import { marksApi } from '@/services/api/marks'
import { errorDetail } from '@/services/api'
import { useChatModels } from '@/services/queries'
import { appendRunMark, invalidatePaperMarks, noteRunSection } from '@/services/queries/marks'
import { loadChatModel } from '@/lib/chatModel'
import { readSse } from '@/services/sse'
import { browserStorage } from '@/components/highlightColors'

export type MarkRunStatus = 'idle' | 'confirm' | 'running' | 'done' | 'error'

export type MarkRun = {
  status: MarkRunStatus
  /** Where a remote model would send the paper, for the confirm step. */
  host: string | null
  progress: { done: number; total: number } | null
  problem: string | null
}

const IDLE: MarkRun = { status: 'idle', host: null, progress: null, problem: null }
const UNREACHABLE = "Can't reach the PaperLab API."
const STOPPED = 'Marking stopped before it finished.'
// The 409s a run answers before it streams; anything else shows the server's detail.
const REFUSALS: Record<string, string> = {
  needs_full_text: "Marks need the paper's full text.",
  paper_not_ready: 'This paper is still processing.',
  no_sections: 'No sections found in this paper.',
  already_running: 'Marking is already running for this paper.',
  no_model: 'No model is set up yet. Add one in Settings.',
  model_not_found: 'The model you picked was removed. Try again to use the default model.',
}

/**
 * Runs the paper's marks with the remembered chat model and follows the SSE stream, as useQuizStream does. A remote
 * model first asks (`confirm`); `confirm()` resends for exactly the model that was asked about. `mark` events add to
 * the list as they arrive; a run that ends, fails or is stopped refetches the list.
 */
export function usePaperMarksRun(paperId: string) {
  const [run, setRun] = useState<MarkRun>(IDLE)
  const client = useQueryClient()
  const models = useChatModels().data ?? []
  const controller = useRef<AbortController | null>(null)
  const asked = useRef<string | null | undefined>(undefined) // the model a 409 was for

  useEffect(() => () => controller.current?.abort(), [])

  async function start(confirmRemote = false) {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    const set = (update: (s: MarkRun) => MarkRun) => {
      if (!current.signal.aborted) setRun(update)
    }
    const fail = (problem: string) => {
      set((s) => ({ ...s, status: 'error', problem }))
      void invalidatePaperMarks(client, paperId)
    }

    set(() => ({ ...IDLE, status: 'running' }))
    const modelId = confirmRemote && asked.current !== undefined ? asked.current : loadChatModel(browserStorage(), models)
    asked.current = modelId
    const response = await marksApi.run(paperId, modelId, confirmRemote, current.signal).catch(() => null)
    if (!response) return fail(UNREACHABLE)
    if (!response.ok || !response.body) {
      const detail = await errorDetail(response.clone())
      if (response.status === 409 && detail === 'remote_model_needs_confirm') {
        const body: { host?: unknown } = await response.clone().json().catch(() => ({}))
        return set(() => ({ ...IDLE, status: 'confirm', host: typeof body.host === 'string' ? body.host : 'a remote model' }))
      }
      return fail(REFUSALS[detail] ?? detail)
    }

    try {
      for await (const { event, data } of readSse(response.body)) {
        if (event === 'progress') {
          const p = JSON.parse(data) as MarkProgress
          set((s) => ({ ...s, progress: { done: p.done, total: p.total } }))
          noteRunSection(client, paperId, p.section_chunk_id, p.cut)
        } else if (event === 'mark') {
          appendRunMark(client, paperId, JSON.parse(data) as PaperMark)
        } else if (event === 'done') {
          set((s) => ({ ...s, status: 'done' }))
          return void invalidatePaperMarks(client, paperId)
        } else if (event === 'error') {
          return fail((JSON.parse(data) as { message: string }).message)
        }
      }
    } catch (error) {
      // A dropped connection or a malformed event: the same as a stream that ends without `done`.
      if (!current.signal.aborted) console.warn('marks stream ended early', error)
    }
    fail(STOPPED)
  }

  /** Stop: the sections already marked stay saved; the list refetches at once. */
  function stop() {
    controller.current?.abort()
    setRun(IDLE)
    void invalidatePaperMarks(client, paperId)
  }

  const confirm = () => start(true)
  return { ...run, start: () => start(false), confirm, stop }
}
