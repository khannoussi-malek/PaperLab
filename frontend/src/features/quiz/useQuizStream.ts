import { useRef, useState } from 'react'
import type { ChatErrorEvent, ChatTokenEvent } from '@/entities'
import { api, errorDetail } from '@/services/api'
import { useChatModels } from '@/services/queries'
import { useInvalidateQuiz } from '@/services/queries/quiz'
import { loadChatModel } from '@/lib/chatModel'
import type { ChatProblem } from '@/entities/refusals'
import { readSse } from '@/services/sse'
import { browserStorage } from '@/components/highlightColors'
import { checkProblem } from '@/features/checks/exitTest'

/** One question or check being run: idle → (confirm →) streaming → done | error. `host`: where a remote model would send the section. */
export type QuizStream = {
  status: 'idle' | 'confirm' | 'streaming' | 'done' | 'error'
  host: string | null
  lines: string[]
  problem: ChatProblem | null
}

type Sender = (modelId: string | null, confirmRemote: boolean, signal: AbortSignal) => Promise<Response>

const IDLE: QuizStream = { status: 'idle', host: null, lines: [], problem: null }
const UNREACHABLE: ChatProblem = { message: "Can't reach the PaperLab API.", retryable: true, reindex: false }
const STOPPED: ChatProblem = { message: 'The question stopped before it finished.', retryable: true, reindex: false }
const REJECTED_CODE = 'question_rejected'
const REJECTED: ChatProblem = { message: "The model's question didn't follow the rules. Try again.", retryable: true, reindex: false }

/**
 * Asks a question on a section, or checks an answer, with the remembered chat model, and follows the SSE stream. A
 * remote model first asks (`confirm`); `confirm()` resends exactly the model the refusal was for. Each token is one
 * line the server kept. A finished stream refetches the quiz.
 */
export function useQuizStream(paperId: string) {
  const [stream, setStream] = useState<QuizStream>(IDLE)
  const invalidate = useInvalidateQuiz(paperId)
  const models = useChatModels().data ?? []
  const controller = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  const asked = useRef<string | null | undefined>(undefined) // the model a 409 was for; confirm() resends exactly it
  const pending = useRef<Sender | null>(null)

  async function start(send: Sender, confirmRemote: boolean) {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    pending.current = send
    const set = (update: (s: QuizStream) => QuizStream) => mounted.current && !current.signal.aborted && setStream(update)
    // A failure refetches too: the answer is stored before the check runs, so the round may have changed.
    const fail = (problem: ChatProblem) => {
      set((s) => ({ ...s, status: 'error', problem }))
      void invalidate()
    }

    set(() => ({ ...IDLE, status: 'streaming' }))
    const modelId = confirmRemote && asked.current !== undefined ? asked.current : loadChatModel(browserStorage(), models)
    asked.current = modelId
    const response = await send(modelId, confirmRemote, current.signal).catch(() => null)
    if (!response) return fail(UNREACHABLE)
    if (!response.ok || !response.body) {
      const detail = await errorDetail(response.clone())
      if (response.status === 409 && detail === 'remote_model_needs_confirm') {
        const body: { host?: unknown } = await response.clone().json().catch(() => ({}))
        return set(() => ({ ...IDLE, status: 'confirm', host: typeof body.host === 'string' ? body.host : 'a remote model' }))
      }
      // checkProblem reads `kind` only for lens_empty, which a quiz never gets.
      return fail(checkProblem(response.status, detail, 'summary'))
    }

    try {
      for await (const { event, data } of readSse(response.body)) {
        if (event === 'token') {
          const text = (JSON.parse(data) as ChatTokenEvent).text
          set((s) => ({ ...s, status: 'streaming', lines: [...s.lines, text] }))
        } else if (event === 'done') {
          set((s) => ({ ...s, status: 'done' }))
          return void invalidate()
        } else if (event === 'error') {
          const { message, retryable } = JSON.parse(data) as ChatErrorEvent
          return fail(message === REJECTED_CODE ? REJECTED : { message, retryable, reindex: false })
        }
      }
    } catch (error) {
      // A dropped connection or a malformed event: the same as a stream that ends without `done`.
      if (!current.signal.aborted) console.warn('quiz stream ended early', error)
    }
    fail(STOPPED)
  }

  const ask = (chunkId: string) => start((model, confirm, signal) => api.askQuiz(paperId, chunkId, model, confirm, signal), false)
  const answer = (roundId: string, text: string) =>
    start((model, confirm, signal) => api.answerQuiz(roundId, text, false, model, confirm, signal), false)
  const retry = (roundId: string) => start((model, confirm, signal) => api.answerQuiz(roundId, null, true, model, confirm, signal), false)
  const confirm = () => (pending.current ? start(pending.current, true) : undefined)
  const cancelConfirm = () => setStream(IDLE)

  return { stream, ask, answer, retry, confirm, cancelConfirm }
}
