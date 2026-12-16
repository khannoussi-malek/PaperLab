// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { AppShell } from '@/layout/AppShell'

vi.mock('@/features/workspaces/WorkspaceSidebar', () => ({ WorkspaceSidebar: () => null }))
vi.mock('@/components/mode-toggle', () => ({ ModeToggle: () => <span>theme</span> }))

afterEach(cleanup)

test('the rail column is hidden below md and the menu button opens it', () => {
  const { container } = render(<AppShell title="T">x</AppShell>)
  const grid = container.firstElementChild as HTMLElement
  expect(grid.className).toContain('grid-cols-1')
  expect(grid.className).toContain('md:grid-cols-[14rem_minmax(0,1fr)]')
  expect(container.querySelector('.hidden.md\\:flex')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
  const dialog = screen.getByRole('dialog', { name: 'Navigation' })
  expect(within(dialog).getByRole('navigation', { name: 'Views' })).toBeTruthy()
})

test('choosing a view closes the drawer', () => {
  render(<AppShell title="T">x</AppShell>)
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Graph' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('while a page loads only the theme menu waits: the way to another view stays open', () => {
  const { rerender } = render(<AppShell title={null} loading>x</AppShell>)
  expect(screen.getByText('theme').closest('[inert]')).not.toBeNull()
  expect(screen.getByRole('button', { name: 'Open navigation' }).closest('[inert]')).toBeNull()
  rerender(<AppShell title="Library">x</AppShell>)
  expect(screen.getByText('theme').closest('[inert]')).toBeNull()
})

test("a drawer opened while the page's code loads stays open when the page's own shell takes over", () => {
  const { rerender } = render(<AppShell key="stand-in" title={null} loading>x</AppShell>)
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
  rerender(<AppShell key="page" title="Library">x</AppShell>)
  expect(screen.getByRole('dialog', { name: 'Navigation' })).toBeTruthy()
})

test("a page's own shell opens closed, even after a stand-in's drawer was closed again", () => {
  const { rerender } = render(<AppShell key="stand-in" title={null} loading>x</AppShell>)
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  rerender(<AppShell key="page" title="Library">x</AppShell>)
  expect(screen.queryByRole('dialog')).toBeNull()
  rerender(<AppShell key="next-page" title="Graph">x</AppShell>)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a stand-in left with its drawer open, before its page arrived, opens no drawer on the next page', () => {
  const first = render(<AppShell title={null} loading>x</AppShell>)
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
  first.unmount() // a back gesture: the stand-in goes without the page it stood in for
  render(<AppShell title="Library">x</AppShell>)
  expect(screen.queryByRole('dialog')).toBeNull()
})
