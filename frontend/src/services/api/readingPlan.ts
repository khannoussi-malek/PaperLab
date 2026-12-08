import { request, sendJson } from '../http'
import type { Plan, PlanItem, PlanPatch, QuestionIn } from '@/entities'

/** The reading plan is its own namespace, as marks: `get` and `patch` would clash with other endpoints. */
export const readingPlanApi = {
  get: (paperId: string) => request<Plan>(`/api/papers/${paperId}/plan`),
  addQuestion: (paperId: string, text: string) =>
    request<PlanItem>(`/api/papers/${paperId}/plan/questions`, sendJson('POST', { text } satisfies QuestionIn)),
  patch: (itemId: string, body: PlanPatch) => request<PlanItem>(`/api/plan/${itemId}`, sendJson('PATCH', body)),
  /** Answers 204: `request` returns undefined for it. */
  remove: (itemId: string) => request<void>(`/api/plan/${itemId}`, { method: 'DELETE' }),
  /** The raw response, as marksApi.run: on success its body is the background SSE stream. */
  runBackground: (paperId: string, modelId: string | null, confirmRemote: boolean, signal?: AbortSignal) =>
    fetch(`/api/papers/${paperId}/background/run`, {
      ...sendJson('POST', { model_id: modelId, confirm_remote: confirmRemote }),
      signal,
    }),
}
