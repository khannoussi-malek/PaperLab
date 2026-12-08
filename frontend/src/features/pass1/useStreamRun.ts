import { useEffect, useRef, useState } from 'react'
import { errorDetail } from '@/services/api'
import { useChatModels } from '@/services/queries'
import { loadChatModel } from '@/lib/chatModel'
import { readSse } from '@/services/sse'
import { browserStorage } from '@/components/highlightColors'

export type StreamRunStatus = 'idle' | 'confirm' | 'running' | 'done' | 'error'

/** A run's state: its status, the host a remote model would send to, and the problem shown. `P` adds run-specific fields. */
export type StreamRun<P extends object> = {
  status: StreamRunStatus
  host: string | null
  problem: string | null
} & P

export type SetRun<P extends object> = (update: (s: StreamRun<P>) => StreamRun<P>) => void

/** A stream event's outcome: `done` and `error` end the run; anything else (or nothing) keeps it going. */
export type EventOutcome = 'done' | 'error' | void

export type StreamRunOptions<P extends object> = {
  /** The run's own fields at rest, e.g. `{ progress: null }`. */
  idle: P
  send: (modelId: string | null, confirmRemote: boolean, signal: AbortSignal) => Promise<Response>
  onEvent: (event: string, data: string, set: SetRun<P>) => EventOutcome
  /** Called whenever the run ends: done, failed, or stopped. */
  refresh: () => void
  /** The 409 detail to message; anything else shows the server's detail. */
  refusals: Record<string, string>
  stopped: string
}

const UNREACHABLE = "Can't reach the PaperLab API."
/** The 409s every stream run can answer before it streams. */
export const REFUSALS: Record<string, string> = {
  paper_not_ready: 'This paper is still processing.',
  no_model: 'No model is set up yet. Add one in Settings.',
  model_not_found: 'The model you picked was removed. Try again to use the default model.',
}

/**
 * Runs a POST that streams SSE, with the remembered chat model. A remote model first asks (`confirm`); `confirm()` resends
 * for exactly the model that was asked about. `stop` aborts the stream. Each run supplies its own events and refusals.
 */
export function useStreamRun<P extends object>(options: StreamRunOptions<P>) {
  const idle = (): StreamRun<P> => ({ status: 'idle', host: null, problem: null, ...options.idle })
  const [run, setRun] = useState<StreamRun<P>>(idle)
  const models = useChatModels().data ?? []
  const controller = useRef<AbortController | null>(null)
  const asked = useRef<string | null | undefined>(undefined) // the model a 409 was for

  useEffect(() => () => controller.current?.abort(), [])

  async function start(confirmRemote = false) {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    const set: SetRun<P> = (update) => {
      if (!current.signal.aborted) setRun(update)
    }
    const fail = (problem: string) => {
      set((s) => ({ ...s, status: 'error', problem }))
      options.refresh()
    }

    set(() => ({ ...idle(), status: 'running' }))
    const modelId = confirmRemote && asked.current !== undefined ? asked.current : loadChatModel(browserStorage(), models)
    asked.current = modelId
    const response = await options.send(modelId, confirmRemote, current.signal).catch(() => null)
    if (!response) return fail(UNREACHABLE)
    if (!response.ok || !response.body) {
      const detail = await errorDetail(response.clone())
      if (response.status === 409 && detail === 'remote_model_needs_confirm') {
        const body: { host?: unknown } = await response.clone().json().catch(() => ({}))
        return set(() => ({ ...idle(), status: 'confirm', host: typeof body.host === 'string' ? body.host : 'a remote model' }))
      }
      return fail(options.refusals[detail] ?? detail)
    }

    try {
      for await (const { event, data } of readSse(response.body)) {
        const outcome = options.onEvent(event, data, set)
        if (outcome === 'done') {
          set((s) => ({ ...s, status: 'done' }))
          return options.refresh()
        }
        if (outcome === 'error') return fail((JSON.parse(data) as { message: string }).message)
      }
    } catch (error) {
      // A dropped connection or a malformed event: the same as a stream that ends without `done`.
      if (!current.signal.aborted) console.warn('run stream ended early', error)
    }
    fail(options.stopped)
  }

  /** Stop: what the stream already saved stays; the run's data refreshes at once. */
  function stop() {
    controller.current?.abort()
    setRun(idle())
    options.refresh()
  }

  return { ...run, start: () => start(false), confirm: () => start(true), stop }
}
