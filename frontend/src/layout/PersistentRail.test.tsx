// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PersistentRail, RailSlot } from '@/layout/PersistentRail'

vi.mock('@/features/workspaces/WorkspaceSidebar', () => ({ WorkspaceSidebar: () => null }))
afterEach(() => {
  window.location.hash = ''
})

// Two "pages", each drawing its own shell with a sidebar slot, as every view does.
function Library() {
  return <section aria-label="Library page"><RailSlot /></section>
}
function Graph() {
  return <section aria-label="Graph page"><RailSlot /></section>
}

describe('the persistent sidebar', () => {
  it('is one sidebar for the whole app, moved into each page\'s slot rather than drawn again', () => {
    window.location.hash = '#/'
    const { rerender } = render(<><Library /><PersistentRail /></>)
    const nav = screen.getByRole('navigation', { name: 'Views' })
    expect(screen.getByRole('region', { name: 'Library page' })).toContainElement(nav)

    rerender(<><Graph /><PersistentRail /></>)
    const after = screen.getByRole('navigation', { name: 'Views' })
    expect(after).toBe(nav)
    expect(screen.getByRole('region', { name: 'Graph page' })).toContainElement(after)
  })

  it('keeps the keyboard where it was when it moves to the next page', () => {
    window.location.hash = '#/'
    const { rerender } = render(<><Library /><PersistentRail /></>)
    screen.getByRole('link', { name: 'Notes' }).focus()
    rerender(<><Graph /><PersistentRail /></>)
    expect(screen.getByRole('link', { name: 'Notes' })).toHaveFocus()
  })

  it('forgets it after a page without the sidebar, so coming back later moves nothing', async () => {
    window.location.hash = '#/'
    const { rerender } = render(<><Library /><PersistentRail /></>)
    screen.getByRole('link', { name: 'Notes' }).focus()
    rerender(<><section aria-label="Reader" /><PersistentRail /></>)
    await Promise.resolve() // the reader is on screen now
    rerender(<><Library /><PersistentRail /></>)
    expect(document.body).toHaveFocus()
  })

  it.each([
    ['before', () => <section><input aria-label="Name" autoFocus /><RailSlot /></section>],
    ['after', () => <section><RailSlot /><input aria-label="Name" autoFocus /></section>],
  ])('takes no focus from a page that put it in a field %s the sidebar', (_, Page) => {
    window.location.hash = '#/'
    const { rerender } = render(<><Library /><PersistentRail /></>)
    screen.getByRole('link', { name: 'Notes' }).focus()
    rerender(<><Page /><PersistentRail /></>)
    expect(screen.getByLabelText('Name')).toHaveFocus()
  })

  it('steps out of the page cross-fade (its own view-transition name), so only the live sidebar shows while its pill glides', () => {
    window.location.hash = '#/'
    render(<><Library /><PersistentRail /></>)
    expect(screen.getByRole('navigation', { name: 'Views' }).parentElement).toHaveClass('app-rail')
  })

  it('stays out of the page while no shell shows it (the reader, first-run setup)', () => {
    render(<><section aria-label="Reader" /><PersistentRail /></>)
    expect(screen.queryByRole('navigation', { name: 'Views' })).toBeNull()
  })
})
