import { request, sendJson } from '../http'
import type { Note, QuizOut, SectionReads } from '@/entities'

export const quizApi = {
  listQuiz: (paperId: string) => request<QuizOut>(`/api/papers/${paperId}/quiz`),
  sectionReads: (paperId: string) => request<SectionReads>(`/api/papers/${paperId}/section-reads`),
  /** Ticks (PUT) or unticks (DELETE) a section as read; both answer 204. */
  setSectionRead: (paperId: string, chunkId: string, read: boolean) =>
    request<void>(`/api/papers/${paperId}/section-reads/${chunkId}`, { method: read ? 'PUT' : 'DELETE' }),
  /** The raw response: on success its body is the question's SSE stream, whose one token is "Question: …". */
  askQuiz: (paperId: string, chunkId: string, modelId: string | null, confirmRemote: boolean, signal?: AbortSignal) =>
    fetch(`/api/papers/${paperId}/quiz/sections/${chunkId}/rounds`, {
      ...sendJson('POST', { model_id: modelId, confirm_remote: confirmRemote }),
      signal,
    }),
  /** The raw response, as askQuiz: the check's SSE stream, one token per kept "Got/Missed/Wrong: …" line. `retry` re-checks without a new answer. */
  answerQuiz: (roundId: string, answer: string | null, retry: boolean, modelId: string | null, confirmRemote: boolean, signal?: AbortSignal) =>
    fetch(`/api/quiz/rounds/${roundId}/answer`, {
      ...sendJson('POST', { model_id: modelId, confirm_remote: confirmRemote, answer, retry }),
      signal,
    }),
  saveQuizNote: (paperId: string, chunkId: string) =>
    request<Note>(`/api/papers/${paperId}/quiz/sections/${chunkId}/note`, { method: 'POST' }),
}
