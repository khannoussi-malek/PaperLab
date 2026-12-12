import { describe, expect, it, test } from 'vitest'
import { continueRefusal, runStatusText } from '@/features/search/continueText'

test('the three refusals read in plain words, anything else stays raw', () => {
  expect(continueRefusal('nothing_left_to_fetch')).toBe('Every source is already finished.')
  expect(continueRefusal('search_run_already_running')).toBe('This search is already running.')
  expect(continueRefusal('search_run_still_stopping')).toBe('Still stopping the last pass; try again in a few seconds.')
  expect(continueRefusal('boom')).toBe('boom')
})

describe('runStatusText', () => {
  it('says a run\'s state in plain words, never the internal status', () => {
    expect(['running', 'stopping', 'stopped', 'exhausted', 'failed', 'cancelled', 'odd'].map(runStatusText)).toEqual([
      'Searching', 'Stopping', 'Stopped', 'Finished', 'Failed', 'Cancelled', 'odd',
    ])
  })
})
