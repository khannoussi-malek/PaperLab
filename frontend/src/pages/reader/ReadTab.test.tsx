// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ReadTab } from './ReadTab'

const renderTab = (tab: 'pass1' | 'quiz' | 'pass3', readingPass = 0, onTabChange = vi.fn()) => {
  render(<ReadTab tab={tab} onTabChange={onTabChange} readingPass={readingPass} pass1={<p>one</p>} quiz={<p>two</p>} pass3={<p>three</p>} />)
  return onTabChange
}

it('names the three passes, shows the one in the URL and keeps the others mounted', () => {
  renderTab('quiz')
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['1First pass', '2Second pass', '3Third pass'])
  expect(screen.getByRole('tab', { name: 'Second pass' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByText('two')).toBeVisible()
  expect(screen.getByText('one')).not.toBeVisible()
})

it('ticks the passes the reader marked done', () => {
  renderTab('pass1', 2)
  expect(screen.getByRole('tab', { name: 'First pass, done' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Second pass, done' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Third pass' })).toBeTruthy()
})

it('picking a pass changes the tab', () => {
  const onTabChange = renderTab('pass1')
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Third pass' }))
  expect(onTabChange).toHaveBeenCalledWith('pass3')
})

it('draws an edge under the passes, so the pass content scrolls out of sight under a line', () => {
  renderTab('pass1')
  expect(screen.getByRole('tablist', { name: 'Passes' }).parentElement!.className).toContain('border-b')
})
