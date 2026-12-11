import {
  MIN_SPEECH_MS,
  NEGATIVE_THRESHOLD,
  PRE_SPEECH_PAD_MS,
  SILENCE_MS,
  SPEECH_THRESHOLD,
  VAD_MODEL,
  VOICE_ASSETS,
} from './voiceConstants'

export type MicrophoneHandlers = {
  /** Every 32 ms frame's chance of being speech, 0 to 1. */
  onFrame: (probability: number) => void
  onSpeechStart: () => void
  /** The finished utterance: 16 kHz mono float32. */
  onSpeechEnd: (audio: Float32Array) => void
  /** The track died (unplugged, revoked): nothing more will be heard. */
  onEnded: () => void
  /** The track is open but sending silence, and when sound returns. */
  onMuted: () => void
  onUnmuted: () => void
}

export type Microphone = {
  stop: () => Promise<void>
  /** False when the browser did not turn echo cancelling on; the app would then hear its own voice. */
  echoCancelled: boolean
}

/** A reason in words, for the reader. */
export class MicrophoneError extends Error {}

export const MICROPHONE_IN_USE = 'The microphone is already on in PaperLab. Turn it off first.'
// One microphone user at a time: voice chat and dictation would otherwise both hear, and answer, the same words.
let inUse = false

function describe(error: unknown): string {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone access was refused. You can allow it in your system settings.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found.'
  if (name === 'NotReadableError') return 'The microphone is in use by another app.'
  return 'The microphone could not be started.'
}

/**
 * Opens the microphone and starts listening for questions. The speech detector (a model and a wasm runtime) loads
 * here, on first use, so the app's first load doesn't carry it. Rejects with a MicrophoneError.
 */
export async function startMicrophone(handlers: MicrophoneHandlers): Promise<Microphone> {
  if (inUse) throw new MicrophoneError(MICROPHONE_IN_USE)
  inUse = true
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    })
  } catch (error) {
    inUse = false
    throw new MicrophoneError(describe(error))
  }
  const track = stream.getAudioTracks()[0]
  const release = () => stream.getTracks().forEach((t) => t.stop())
  const watched = [
    ['ended', handlers.onEnded],
    ['mute', handlers.onMuted],
    ['unmute', handlers.onUnmuted],
  ] as const
  const unwatch = () => watched.forEach(([event, listener]) => track?.removeEventListener(event, listener))
  try {
    for (const [event, listener] of watched) track.addEventListener(event, listener) // no audio track: lands in catch
    const { MicVAD } = await import('@ricky0123/vad-web')
    const vad = await MicVAD.new({
      model: VAD_MODEL,
      startOnLoad: true,
      baseAssetPath: VOICE_ASSETS,
      // Absolute on purpose: the runtime imports its wasm loader from here, and Vite's dev server turns a root-relative
      // dynamic import into "?import" and then refuses it as a public file.
      onnxWASMBasePath: `${location.origin}${VOICE_ASSETS}`,
      positiveSpeechThreshold: SPEECH_THRESHOLD,
      negativeSpeechThreshold: NEGATIVE_THRESHOLD,
      redemptionMs: SILENCE_MS,
      preSpeechPadMs: PRE_SPEECH_PAD_MS,
      minSpeechMs: MIN_SPEECH_MS,
      getStream: async () => stream,
      onFrameProcessed: ({ isSpeech }) => handlers.onFrame(isSpeech),
      onSpeechStart: handlers.onSpeechStart,
      onSpeechEnd: handlers.onSpeechEnd,
    })
    let stopped = false
    return {
      echoCancelled: track.getSettings().echoCancellation !== false,
      stop: async () => {
        if (stopped) return // a second stop of an old microphone must not free a newer one's hold
        stopped = true
        unwatch()
        inUse = false // at once: a start right after a stop must not wait for the detector to wind down
        try {
          await vad.destroy()
        } finally {
          release()
        }
      },
    }
  } catch (error) {
    console.warn('the speech detector did not start', error)
    unwatch()
    release()
    inUse = false
    throw new MicrophoneError(describe(null))
  }
}
