// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  destroy: vi.fn(async () => {}),
  getUserMedia: vi.fn(),
  stopTrack: vi.fn(),
  settings: { echoCancellation: true } as MediaTrackSettings,
}))
vi.mock('@ricky0123/vad-web', () => ({ MicVAD: { new: mocks.create } }))

import { MICROPHONE_IN_USE, startMicrophone, type Microphone } from './microphone'

const track = Object.assign(new EventTarget(), { stop: mocks.stopTrack, getSettings: () => mocks.settings })
const stream = { getAudioTracks: () => [track], getTracks: () => [track] }
const handlers = () => ({
  onFrame: vi.fn(),
  onSpeechStart: vi.fn(),
  onSpeechEnd: vi.fn(),
  onEnded: vi.fn(),
  onMuted: vi.fn(),
  onUnmuted: vi.fn(),
})
// Every microphone a test opens is closed after it, so the next test may open one.
let opened: Microphone[] = []
const start = async (h = handlers()) => {
  const mic = await startMicrophone(h)
  opened.push(mic)
  return mic
}
afterEach(async () => {
  await Promise.allSettled(opened.map((mic) => mic.stop()))
  opened = []
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.settings = { echoCancellation: true }
  mocks.getUserMedia.mockResolvedValue(stream)
  mocks.create.mockResolvedValue({ destroy: mocks.destroy })
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: mocks.getUserMedia }, configurable: true })
})

it('asks for echo cancelling and loads the detector with the tuned options from the bundled assets', async () => {
  await start()
  expect(mocks.getUserMedia.mock.calls[0][0].audio).toMatchObject({ echoCancellation: true, channelCount: 1 })
  expect(mocks.create.mock.calls[0][0]).toMatchObject({
    model: 'v5',
    startOnLoad: true,
    baseAssetPath: '/voice/',
    // Absolute: Vite's dev server rewrites a root-relative dynamic import to "?import" and then refuses a public file.
    onnxWASMBasePath: `${location.origin}/voice/`,
    positiveSpeechThreshold: 0.5,
    negativeSpeechThreshold: 0.35,
    redemptionMs: 800,
    preSpeechPadMs: 300,
    minSpeechMs: 250,
  })
  expect(await mocks.create.mock.calls[0][0].getStream()).toBe(stream)
})

it('hands the detector’s events to the page', async () => {
  const h = handlers()
  await start(h)
  const options = mocks.create.mock.calls[0][0]
  const audio = new Float32Array(4)
  options.onFrameProcessed({ isSpeech: 0.9, notSpeech: 0.1 }, new Float32Array(512))
  options.onSpeechStart()
  options.onSpeechEnd(audio)
  expect(h.onFrame).toHaveBeenCalledWith(0.9)
  expect(h.onSpeechStart).toHaveBeenCalled()
  expect(h.onSpeechEnd).toHaveBeenCalledWith(audio)
})

it('reports whether the browser really cancels echo', async () => {
  const first = await start()
  expect(first.echoCancelled).toBe(true)
  await first.stop()
  mocks.settings = { echoCancellation: false }
  expect((await start()).echoCancelled).toBe(false)
})

it('says plainly when access is refused or there is no microphone, and loads nothing', async () => {
  mocks.getUserMedia.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'))
  await expect(start()).rejects.toThrow('Microphone access was refused. You can allow it in your system settings.')
  mocks.getUserMedia.mockRejectedValueOnce(new DOMException('none', 'NotFoundError'))
  await expect(start()).rejects.toThrow('No microphone was found.')
  expect(mocks.create).not.toHaveBeenCalled()
})

it('lets go of the microphone when the detector cannot load', async () => {
  mocks.create.mockRejectedValueOnce(new Error('missing model'))
  await expect(start()).rejects.toThrow('The microphone could not be started.')
  expect(mocks.stopTrack).toHaveBeenCalled()
})

it('stop destroys the detector and stops the track', async () => {
  const mic = await start()
  await mic.stop()
  expect(mocks.destroy).toHaveBeenCalled()
  expect(mocks.stopTrack).toHaveBeenCalled()
})

it('stop releases the track even when the detector will not destroy', async () => {
  mocks.destroy.mockRejectedValueOnce(new Error('worklet gone'))
  const mic = await start()
  await expect(mic.stop()).rejects.toThrow('worklet gone')
  expect(mocks.stopTrack).toHaveBeenCalled()
})

it('tells the page when the track ends, mutes or unmutes, until stopped', async () => {
  const h = handlers()
  const mic = await start(h)
  track.dispatchEvent(new Event('mute'))
  track.dispatchEvent(new Event('unmute'))
  track.dispatchEvent(new Event('ended'))
  expect(h.onMuted).toHaveBeenCalledOnce()
  expect(h.onUnmuted).toHaveBeenCalledOnce()
  expect(h.onEnded).toHaveBeenCalledOnce()
  await mic.stop()
  track.dispatchEvent(new Event('mute'))
  expect(h.onMuted).toHaveBeenCalledOnce() // listeners are gone
})

it('refuses a second microphone while one is open, and opens again once it is stopped', async () => {
  const mic = await start()
  await expect(start()).rejects.toThrow(MICROPHONE_IN_USE)
  expect(mocks.getUserMedia).toHaveBeenCalledOnce()
  await mic.stop()
  await expect(start()).resolves.toBeDefined()
})

it('frees the microphone for the next start when a start fails', async () => {
  mocks.getUserMedia.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'))
  await expect(start()).rejects.toThrow('Microphone access was refused.')
  mocks.create.mockRejectedValueOnce(new Error('missing model'))
  await expect(start()).rejects.toThrow('The microphone could not be started.')
  await expect(start()).resolves.toBeDefined()
})

it('a start right after a stop is not refused while the detector is still winding down', async () => {
  let finish: () => void = () => {}
  mocks.destroy.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
  const mic = await start()
  const stopping = mic.stop() // not awaited, as the hooks do
  await expect(start()).resolves.toBeDefined()
  finish()
  await stopping
})

it('a stream without an audio track frees the microphone and lets it go', async () => {
  mocks.getUserMedia.mockResolvedValueOnce({ getAudioTracks: () => [], getTracks: () => [track] })
  await expect(start()).rejects.toThrow('The microphone could not be started.')
  expect(mocks.stopTrack).toHaveBeenCalled()
  await expect(start()).resolves.toBeDefined()
})

it('stopping an old microphone twice does not free the microphone a newer start holds', async () => {
  const old = await start()
  await old.stop()
  await start()
  await old.stop()
  await expect(start()).rejects.toThrow(MICROPHONE_IN_USE)
})
