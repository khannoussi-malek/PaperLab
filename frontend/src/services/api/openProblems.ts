import { request, sendJson } from '../http'
import type { Note, ProblemsDraft } from '@/entities'

const draftUrl = (paperId: string) => `/api/papers/${paperId}/open-problems/draft`
const lineUrl = (paperId: string, outputId: string, index: number, action: 'keep' | 'drop') =>
  `${draftUrl(paperId)}/${outputId}/lines/${index}/${action}`

/** The paper's drafted open problems: a namespace, as the nuggets draft's. */
export const openProblemsApi = {
  /** The paper's newest open-problems draft, or null when none was drafted yet. */
  get: (paperId: string) => request<ProblemsDraft | null>(draftUrl(paperId)),
  /** Keeps one line as a Future work note; keeping it again returns the same note. */
  keep: (paperId: string, outputId: string, index: number) => request<Note>(lineUrl(paperId, outputId, index, 'keep'), { method: 'POST' }),
  /** Hides one line for good. */
  drop: (paperId: string, outputId: string, index: number) => request<void>(lineUrl(paperId, outputId, index, 'drop'), { method: 'POST' }),
  /** The raw response, as nuggetsApi.run: on success its body is the draft's SSE stream. */
  run: (paperId: string, modelId: string | null, confirmRemote: boolean, signal?: AbortSignal) =>
    fetch(draftUrl(paperId), { ...sendJson('POST', { model_id: modelId, confirm_remote: confirmRemote }), signal }),
}
