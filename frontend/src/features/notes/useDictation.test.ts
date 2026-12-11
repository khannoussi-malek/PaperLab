// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { api, ApiError } from '@/services/api'
import type { MicrophoneHandlers } from '@/lib/microphone'

const mocks = vi.hoisted(() => ({
  startMicrophone: vi.fn(),
  stop: vi.fn(async () => {}),
  handlers: null as MicrophoneHandlers | null,
}))
vi.mock('@/lib/microphone', async (original) => ({
  ...(await original<typeof import('@/lib/microphone')>()),
  startMicrophone: mocks.startMicrophone,
}))

import { MicrophoneError } from '@/lib/microphone'
import { appendPhrase, useDictation } from './useDictation'

const audio = (n: number) => new Float32Array(n)

beforeEach(() => {
  vi.restoreAllMocks()
  mocks.stop.mockClear()
  mocks.startMicrophone.mockReset().mockImplementation(async (h: MicrophoneHandlers) => {
    mocks.handlers = h
    return { stop: mocks.stop, echoCancelled: true }
  })
})

async function listening(onPhrase = vi.fn()) {
  const hook = renderHook(() => useDictation(onPhrase))
  await act(() => hook.result.current.start())
  return { hook, onPhrase }
}

it('adds a phrase with one space between, and nothing for a phrase with no words', () => {
  expect(appendPhrase('', ' Small models suffice. ')).toBe('Small models suffice.')
  expect(appendPhrase('Claim:', 'small models')).toBe('Claim: small models')
  expect(appendPhrase('Claim:\n', 'small models')).toBe('Claim:\nsmall models')
  expect(appendPhrase('Claim:', '   ')).toBe('Claim:')
})

it('hands each phrase over in the order spoken, even when a later one is turned into words first', async () => {
  let finishFirst: (v: { text: string }) => void = () => {}
  const transcribe = vi.spyOn(api, 'transcribe')
    .mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)))
    .mockResolvedValueOnce({ text: 'second' })
  const { hook, onPhrase } = await listening()
  expect(hook.result.current.state).toBe('listening')

  act(() => {
    mocks.handlers!.onSpeechEnd(audio(4))
    mocks.handlers!.onSpeechEnd(audio(8))
  })
  await waitFor(() => expect(transcribe).toHaveBeenCalledOnce()) // the second waits its turn
  finishFirst({ text: 'first' })

  await waitFor(() => expect(onPhrase).toHaveBeenCalledTimes(2))
  expect(onPhrase.mock.calls).toEqual([['first'], ['second']])
})

it('stop closes the microphone and drops a phrase still on its way', async () => {
  let finish: (v: { text: string }) => void = () => {}
  const transcribe = vi.spyOn(api, 'transcribe').mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
  const { hook, onPhrase } = await listening()
  act(() => mocks.handlers!.onSpeechEnd(audio(4)))
  await waitFor(() => expect(transcribe).toHaveBeenCalledOnce())

  act(() => hook.result.current.stop())
  finish({ text: 'too late' })

  expect(mocks.stop).toHaveBeenCalledOnce()
  expect(hook.result.current.state).toBe('off')
  await new Promise((r) => setTimeout(r))
  expect(onPhrase).not.toHaveBeenCalled()
})

it('closes the microphone when the composer goes away', async () => {
  const { hook } = await listening()
  hook.unmount()
  expect(mocks.stop).toHaveBeenCalledOnce()
})

it('a stop while the microphone is still opening closes it once it opens', async () => {
  let open: () => void = () => {}
  mocks.startMicrophone.mockImplementationOnce(
    () => new Promise((resolve) => (open = () => resolve({ stop: mocks.stop, echoCancelled: true }))),
  )
  const hook = renderHook(() => useDictation(vi.fn()))
  let starting: Promise<void> = Promise.resolve()
  act(() => {
    starting = hook.result.current.start()
  })
  await waitFor(() => expect(mocks.startMicrophone).toHaveBeenCalledOnce()) // it is opening now
  act(() => hook.result.current.stop())
  open()
  await act(() => starting)
  expect(mocks.stop).toHaveBeenCalledOnce()
  expect(hook.result.current.state).toBe('off')
})

it('says why the microphone would not start, and why a phrase was not written', async () => {
  mocks.startMicrophone.mockRejectedValueOnce(new MicrophoneError('The microphone is already on in PaperLab. Turn it off first.'))
  const hook = renderHook(() => useDictation(vi.fn()))
  await act(() => hook.result.current.start())
  expect(hook.result.current).toMatchObject({ state: 'off', problem: 'The microphone is already on in PaperLab. Turn it off first.' })

  vi.spyOn(api, 'transcribe')
    .mockRejectedValueOnce(new ApiError('Voice is off. Turn it on in Settings → Voice.', 503, {}))
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await act(() => hook.result.current.start())
  act(() => mocks.handlers!.onSpeechEnd(audio(4)))
  await waitFor(() => expect(hook.result.current.problem).toBe('Voice is off. Turn it on in Settings → Voice.'))
  act(() => mocks.handlers!.onSpeechEnd(audio(4)))
  await waitFor(() => expect(hook.result.current.problem).toBe("What you said couldn't be turned into words. Try again."))
})

it('a microphone that dies turns dictation off and says so', async () => {
  const { hook } = await listening()
  act(() => mocks.handlers!.onEnded())
  expect(hook.result.current).toMatchObject({ state: 'off', problem: 'The microphone stopped. Press Dictate to go on.' })
  expect(mocks.stop).toHaveBeenCalledOnce()
})

it('Dictate pressed again while the stopped microphone is still opening waits for it, then opens', async () => {
  let open: () => void = () => {}
  mocks.startMicrophone.mockImplementationOnce(
    () => new Promise((resolve) => (open = () => resolve({ stop: mocks.stop, echoCancelled: true }))),
  )
  const hook = renderHook(() => useDictation(vi.fn()))
  let first: Promise<void> = Promise.resolve()
  let second: Promise<void> = Promise.resolve()
  act(() => {
    first = hook.result.current.start()
  })
  await waitFor(() => expect(mocks.startMicrophone).toHaveBeenCalledOnce()) // it is opening now
  act(() => hook.result.current.stop())
  act(() => {
    second = hook.result.current.start()
  })
  expect(mocks.startMicrophone).toHaveBeenCalledOnce() // the second waits for the first opening to settle
  open()
  await act(async () => {
    await first
    await second
  })
  expect(mocks.stop).toHaveBeenCalledOnce() // the stale microphone was closed
  expect(mocks.startMicrophone).toHaveBeenCalledTimes(2)
  expect(hook.result.current.state).toBe('listening')
})

it('a stop before the microphone began to open means it never opens', async () => {
  const hook = renderHook(() => useDictation(vi.fn()))
  let starting: Promise<void> = Promise.resolve()
  act(() => {
    starting = hook.result.current.start()
    hook.result.current.stop()
  })
  await act(() => starting)
  expect(mocks.startMicrophone).not.toHaveBeenCalled()
  expect(hook.result.current.state).toBe('off')
})
