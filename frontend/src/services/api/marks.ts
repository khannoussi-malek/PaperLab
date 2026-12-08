import { request, sendJson } from '../http'
import type { MarkPatch, MarksOut, PaperMark } from '@/entities'

/** Marks are their own namespace (not spread into `api`): `list`, `patch` and `run` would clash with other endpoints. */
export const marksApi = {
  list: (paperId: string) => request<MarksOut>(`/api/papers/${paperId}/marks`),
  patch: (markId: string, body: MarkPatch) => request<PaperMark>(`/api/marks/${markId}`, sendJson('PATCH', body)),
  /** The raw response, as quizApi.askQuiz: on success its body is the run's SSE stream. */
  run: (paperId: string, modelId: string | null, confirmRemote: boolean, signal?: AbortSignal) =>
    fetch(`/api/papers/${paperId}/marks/run`, {
      ...sendJson('POST', { model_id: modelId, confirm_remote: confirmRemote }),
      signal,
    }),
}
