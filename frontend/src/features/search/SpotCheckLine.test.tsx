// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { SpotCheck } from '@/entities'
import { SpotCheckLine } from '@/features/search/SpotCheckLine'

const check = (over: Partial<SpotCheck> = {}): SpotCheck => ({
  items: [], size: 5, checked: 0, relevant: 0, as_of: '2026-12-13T00:00:00Z', ...over,
})

function show(props: Partial<Parameters<typeof SpotCheckLine>[0]> = {}) {
  const onStart = vi.fn()
  const onLeave = vi.fn()
  render(<SpotCheckLine left={40} pending={false} onStart={onStart} onLeave={onLeave} {...props} />)
  return { onStart, onLeave }
}

test('before a check it is one button, with the real number when fewer than five are left', () => {
  const { onStart } = show({ left: 3 })
  fireEvent.click(screen.getByRole('button', { name: 'Check 3 at random' }))
  expect(onStart).toHaveBeenCalledOnce()
  expect(screen.queryByRole('status')).toBeNull()
})

test('with nothing left there is nothing to offer', () => {
  show({ left: 0 })
  expect(screen.queryByRole('button')).toBeNull()
})

test('during a check it counts the decisions and can be left', () => {
  const { onLeave } = show({ check: check({ checked: 2, relevant: 1 }) })
  expect(screen.getByRole('status')).toHaveTextContent('Spot-check: 5 papers picked at random from those left. 2 of 5 checked.')
  fireEvent.click(screen.getByRole('button', { name: 'Back to the ranking' }))
  expect(onLeave).toHaveBeenCalledOnce()
  expect(screen.queryByRole('button', { name: /more/ })).toBeNull()
})

test('none relevant says what a small sample cannot say, and offers more', () => {
  const { onStart } = show({ check: check({ checked: 5 }) })
  expect(screen.getByRole('status')).toHaveTextContent("None of the 5 looked relevant. A small sample, so it can't rule out a miss.")
  fireEvent.click(screen.getByRole('button', { name: 'Check 5 more' }))
  expect(onStart).toHaveBeenCalledOnce()
})

test('any relevant one says keep screening, and offers no second sample', () => {
  show({ check: check({ checked: 5, relevant: 2 }) })
  expect(screen.getByRole('status')).toHaveTextContent('2 of the 5 looked relevant: keep screening.')
  expect(screen.queryByRole('button', { name: /more/ })).toBeNull()
})

test('a relevant last paper does not ask to keep screening an empty list', () => {
  show({ left: 0, check: check({ size: 1, checked: 1, relevant: 1 }) })
  expect(screen.getByRole('status')).toHaveTextContent('That paper looked relevant. Nothing is left to screen.')
})

test('when the sample was all that was left, it says so instead of calling it small', () => {
  show({ left: 0, check: check({ size: 3, checked: 3 }) })
  expect(screen.getByRole('status')).toHaveTextContent('None of the 3 looked relevant. Nothing is left to screen.')
  expect(screen.queryByRole('button', { name: /more/ })).toBeNull()
})
