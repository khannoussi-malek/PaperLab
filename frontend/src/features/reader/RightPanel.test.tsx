// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { ReaderTab } from '@/router/route'
import { RightPanel } from './RightPanel'

function renderPanel(tab: ReaderTab, onTabChange = vi.fn(), readDefault: ReaderTab = 'pass1') {
  const props = {
    width: 400,
    onWidthChange: vi.fn(),
    onTabChange,
    readDefault,
    notes: <p>notes</p>,
    chat: <p>chat</p>,
    read: <p>read</p>,
    related: <p>related</p>,
    data: <p>data</p>,
    evidence: <p>evidence</p>,
  }
  const view = render(<RightPanel tab={tab} {...props} />)
  return { onTabChange, rerender: (next: ReaderTab) => view.rerender(<RightPanel tab={next} {...props} />) }
}

it('shows five top choices: Notes, Chat, Read, Related and a More menu', () => {
  renderPanel('notes')
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Notes', 'Chat', 'Read', 'Related'])
  // More is a menu button beside the tab row, not inside it: a tablist holds only tabs.
  const tablist = screen.getByRole('tablist')
  expect(within(tablist).queryByRole('button')).toBeNull()
  expect(tablist.parentElement!.contains(screen.getByRole('button', { name: 'More' }))).toBe(true)
})

it('a pass is shown under Read, and a Similar link under Related', () => {
  const { rerender } = renderPanel('quiz')
  expect(screen.getByRole('tab', { name: 'Read' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByText('read')).toBeVisible()
  rerender('similar')
  expect(screen.getByRole('tab', { name: 'Related' })).toHaveAttribute('aria-selected', 'true')
})

it('Read opens on the reader’s next pass, then on the last pass shown', () => {
  const { onTabChange, rerender } = renderPanel('notes', vi.fn(), 'quiz')
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Read' }))
  expect(onTabChange).toHaveBeenLastCalledWith('quiz')
  rerender('pass3')
  rerender('notes')
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Read' }))
  expect(onTabChange).toHaveBeenLastCalledWith('pass3')
})

it('Related opens on references, then on the last of references and similar shown', () => {
  const { onTabChange, rerender } = renderPanel('notes')
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Related' }))
  expect(onTabChange).toHaveBeenLastCalledWith('references')
  rerender('similar')
  rerender('chat')
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Related' }))
  expect(onTabChange).toHaveBeenLastCalledWith('similar')
})

it('More picks Data or Evidence, and then reads as the one shown', async () => {
  const { onTabChange, rerender } = renderPanel('notes')
  fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Data' }))
  expect(onTabChange).toHaveBeenLastCalledWith('data')
  rerender('data')
  expect(screen.getByRole('button', { name: 'Data' })).toHaveAttribute('data-active', 'true')
  expect(screen.getByText('data')).toBeVisible()
})
