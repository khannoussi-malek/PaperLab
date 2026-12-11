import type { VoiceStatus } from '@/entities'

/** Why a microphone button can't be used yet, per stage. A failed status read says so instead of "getting ready" forever. */
export function notReadyTooltip(status: VoiceStatus | undefined, statusFailed: boolean): string | undefined {
  if (status?.stage === 'ready') return undefined
  if (statusFailed) return 'Voice status unavailable. Try again in a moment.'
  if (status?.stage === 'off') return "Voice isn't running. Turn it on in Settings → Voice."
  if (status?.stage === 'failed') return status.detail || 'Voice failed to start.'
  return 'Voice is getting ready'
}
