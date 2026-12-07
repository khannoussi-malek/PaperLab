// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/services/api'
import { CHAT_MODEL_KEY } from '@/lib/chatModel'
import { useQuizStream } from './useQuizStream'

const invalidate = vi.fn()
vi.mock('@/services/queries/quiz', () => ({ useInvalidateQuiz: () => invalidate }))
vi.mock('@/services/queries', () => ({
  useChatModels: () => ({ data: [{ id: 'm1', is_default: true }, { id: 'm2', is_default: false }] }),
}))

const sse = (...events: [string, unknown][]) =>
  new Response(events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  })
const refusal = (detail: string) => Response.json({ detail, host: 'api.anthropic.com' }, { status: 409 })
const QUESTION = 'Question: Why are the dot products divided by √dk?'

beforeEach(() => {
  invalidate.mockReset()
  localStorage.clear()
})
afterEach(() => vi.restoreAllMocks())

describe('useQuizStream', () => {
  it('streams the question line, then ends done and refetches the quiz', async () => {
    vi.spyOn(api, 'askQuiz').mockResolvedValue(sse(['token', { text: QUESTION }], ['done', { output_id: 'o1' }]))
    const { result } = renderHook(() => useQuizStream('p1'))
    await act(() => result.current.ask('c1'))
    expect(result.current.stream).toMatchObject({ status: 'done', lines: [QUESTION], problem: null })
    await waitFor(() => expect(invalidate).toHaveBeenCalled())
  })

  it('asks first on a remote model, and resends with confirm_remote on confirm()', async () => {
    const spy = vi.spyOn(api, 'askQuiz').mockResolvedValue(refusal('remote_model_needs_confirm'))
    const { result } = renderHook(() => useQuizStream('p1'))
    await act(() => result.current.ask('c1'))
    expect(result.current.stream).toMatchObject({ status: 'confirm', host: 'api.anthropic.com', problem: null })
    spy.mockResolvedValue(sse(['done', { output_id: 'o1' }]))
    await act(() => result.current.confirm())
    expect(spy).toHaveBeenLastCalledWith('p1', 'c1', 'm1', true, expect.anything())
    expect(result.current.stream.status).toBe('done')
  })

  it('maps a question_rejected error to the rules message', async () => {
    vi.spyOn(api, 'askQuiz').mockResolvedValue(sse(['error', { message: 'question_rejected', retryable: false }]))
    const { result } = renderHook(() => useQuizStream('p1'))
    await act(() => result.current.ask('c1'))
    expect(result.current.stream).toMatchObject({
      status: 'error',
      problem: { message: "The model's question didn't follow the rules. Try again.", retryable: true },
    })
  })

  it('a check that fails refetches the quiz: the answer was stored before the check ran', async () => {
    vi.spyOn(api, 'answerQuiz').mockResolvedValue(sse(['error', { message: 'The model stopped.', retryable: true }]))
    const { result } = renderHook(() => useQuizStream('p1'))
    await act(() => result.current.answer('r1', 'An answer'))
    expect(result.current.stream.status).toBe('error')
    expect(invalidate).toHaveBeenCalled()
  })

  it('sends the typed answer with the remembered model', async () => {
    localStorage.setItem(CHAT_MODEL_KEY, 'm2')
    const spy = vi.spyOn(api, 'answerQuiz').mockResolvedValue(sse(['token', { text: 'Got: keeping values small' }], ['done', { output_id: 'o' }]))
    const { result } = renderHook(() => useQuizStream('p1'))
    await act(() => result.current.answer('r1', 'To keep the numbers small?'))
    expect(spy).toHaveBeenCalledWith('r1', 'To keep the numbers small?', false, 'm2', false, expect.anything())
    expect(result.current.stream).toMatchObject({ status: 'done', lines: ['Got: keeping values small'] })
  })

  it('retry() checks the same round again with no new answer', async () => {
    const spy = vi.spyOn(api, 'answerQuiz').mockResolvedValue(sse(['done', { output_id: 'o' }]))
    const { result } = renderHook(() => useQuizStream('p1'))
    await act(() => result.current.retry('r1'))
    expect(spy).toHaveBeenCalledWith('r1', null, true, 'm1', false, expect.anything())
  })
})
