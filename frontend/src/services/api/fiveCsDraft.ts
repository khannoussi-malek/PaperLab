import { request, sendJson } from '../http'
import type { DraftC, FiveCsDraft, Note } from '@/entities'

/** The draft is its own namespace, as marks: `get` and `run` would clash with other endpoints. */
export const fiveCsDraftApi = {
  /** The paper's newest draft, or null when none was drafted yet. */
  get: (paperId: string) => request<FiveCsDraft | null>(`/api/papers/${paperId}/five-cs/draft`),
  /** Saves the kept Cs as one note; a draft whose cited marks changed answers 409 `draft_stale`. */
  saveNote: (paperId: string, outputId: string, keep: DraftC[]) =>
    request<Note>(`/api/papers/${paperId}/five-cs/draft/${outputId}/note`, sendJson('POST', { keep })),
  /** The raw response, as marksApi.run: on success its body is the draft's SSE stream. */
  run: (paperId: string, modelId: string | null, confirmRemote: boolean, signal?: AbortSignal) =>
    fetch(`/api/papers/${paperId}/five-cs/draft`, {
      ...sendJson('POST', { model_id: modelId, confirm_remote: confirmRemote }),
      signal,
    }),
}
