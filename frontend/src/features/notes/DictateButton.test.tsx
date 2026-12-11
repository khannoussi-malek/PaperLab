// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { VoiceStatus } from '@/entities'

const status = vi.hoisted(() => ({ data: undefined as VoiceStatus | undefined, isError: false }))
vi.mock('@/services/queries', async (original) => ({
  ...(await original<typeof import('@/services/queries')>()),
  useVoiceStatus: () => status,
}))

import { DictateButton } from './DictateButton'

const dictation = (on: boolean) => ({ state: on ? ('listening' as const) : ('off' as const), on, problem: null, start: vi.fn(), stop: vi.fn() })

it('is off, with the reason, while voice is not running; an open microphone can always be turned off', () => {
  status.data = { ready: false, stage: 'off', detail: null }
  const { rerender } = render(<DictateButton dictation={dictation(false)} />)
  const button = screen.getByRole('button', { name: 'Dictate' })
  expect(button).toBeDisabled()
  expect(button).toHaveAttribute('title', "Voice isn't running. Turn it on in Settings → Voice.")

  rerender(<DictateButton dictation={dictation(true)} />)
  expect(screen.getByRole('button', { name: 'Stop dictating' })).toBeEnabled()
  expect(screen.getByRole('status')).toHaveTextContent('Listening')
})
