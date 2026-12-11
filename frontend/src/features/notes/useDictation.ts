import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '@/services/api'
import { MicrophoneError, startMicrophone, type Microphone } from '@/lib/microphone'

export type DictationState = 'off' | 'starting' | 'listening'

const ENDED = 'The microphone stopped. Press Dictate to go on.'
const NOT_HEARD = "What you said couldn't be turned into words. Try again."
const NOT_STARTED = 'The microphone could not be started.'

/** A phrase added to a note's text: a space between, nothing for a phrase with no words. */
export function appendPhrase(body: string, phrase: string): string {
  const words = phrase.trim()
  if (!words) return body
  return !body || /\s$/.test(body) ? body + words : `${body} ${words}`
}

/**
 * Dictation into a note: while on, every pause ends a phrase, which the local voice program turns into words and
 * `onPhrase` receives, in the order spoken. Nothing is saved here. A stop (or unmount) drops phrases still on their way.
 */
export function useDictation(onPhrase: (words: string) => void) {
  const [state, setState] = useState<DictationState>('off')
  const [problem, setProblem] = useState<string | null>(null)
  const mic = useRef<Microphone | null>(null)
  const session = useRef(0) // each start and stop opens a new one; late work of an old one is dropped
  const queue = useRef<Promise<void>>(Promise.resolve())
  const opening = useRef<Promise<void>>(Promise.resolve()) // a start waits for the one before it to settle
  const phrase = useRef(onPhrase)
  useEffect(() => {
    phrase.current = onPhrase
  })

  function stop() {
    session.current += 1
    const open = mic.current
    mic.current = null
    setState('off')
    open?.stop().catch((error: unknown) => console.warn('the microphone did not stop cleanly', error))
  }

  useEffect(() => stop, []) // eslint-disable-line react-hooks/exhaustive-deps -- unmount only

  function heard(id: number, audio: Float32Array) {
    // one at a time, so phrases land in the order they were spoken
    queue.current = queue.current.then(async () => {
      try {
        const { text } = await api.transcribe(audio)
        if (session.current === id) phrase.current(text)
      } catch (error) {
        if (session.current === id) setProblem(error instanceof ApiError && error.message ? error.message : NOT_HEARD)
      }
    })
  }

  function start(): Promise<void> {
    const id = ++session.current
    setProblem(null)
    setState('starting')
    // A stopped start may still be opening the microphone; it closes it once open, and only then is it free.
    opening.current = opening.current.then(() => open(id))
    return opening.current
  }

  async function open(id: number) {
    if (session.current !== id) return // stopped or restarted before its turn came
    try {
      const opened = await startMicrophone({
        onFrame: () => {},
        onSpeechStart: () => {},
        onSpeechEnd: (audio) => heard(id, audio),
        onEnded: () => {
          if (session.current !== id) return
          stop()
          setProblem(ENDED)
        },
        onMuted: () => {},
        onUnmuted: () => {},
      })
      if (session.current !== id) return void opened.stop().catch(() => {}) // stopped while it was opening
      mic.current = opened
      setState('listening')
    } catch (error) {
      if (session.current !== id) return
      setState('off')
      setProblem(error instanceof MicrophoneError ? error.message : NOT_STARTED)
    }
  }

  return { state, on: state !== 'off', problem, start, stop }
}
