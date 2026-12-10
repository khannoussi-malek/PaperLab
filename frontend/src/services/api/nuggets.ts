import { request, sendJson } from '../http'
import type { Note, NuggetDraft, PaperTouch } from '@/entities'

const draftUrl = (paperId: string) => `/api/papers/${paperId}/nuggets/draft`
const lineUrl = (paperId: string, outputId: string, index: number, action: 'keep' | 'drop') =>
  `${draftUrl(paperId)}/${outputId}/lines/${index}/${action}`

/** The paper's suggested nuggets: a namespace, as the five Cs draft's. */
export const nuggetsApi = {
  /** The paper's newest nuggets draft, or null when none was suggested yet. */
  get: (paperId: string) => request<NuggetDraft | null>(draftUrl(paperId)),
  /** Keeps one line as a Nugget note; keeping it again returns the same note. A changed mark answers 409 `draft_stale`. */
  keep: (paperId: string, outputId: string, index: number) => request<Note>(lineUrl(paperId, outputId, index, 'keep'), { method: 'POST' }),
  /** Hides one line for good. */
  drop: (paperId: string, outputId: string, index: number) => request<void>(lineUrl(paperId, outputId, index, 'drop'), { method: 'POST' }),
  /** Up to 3 of the reader's nuggets from other papers that this paper comes close to, closest first. */
  touches: (paperId: string) => request<PaperTouch[]>(`/api/papers/${paperId}/nugget-touches`),
  /** The raw response, as marksApi.run: on success its body is the draft's SSE stream. */
  run: (paperId: string, modelId: string | null, confirmRemote: boolean, signal?: AbortSignal) =>
    fetch(draftUrl(paperId), { ...sendJson('POST', { model_id: modelId, confirm_remote: confirmRemote }), signal }),
}
