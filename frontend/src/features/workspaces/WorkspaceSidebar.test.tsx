// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { sileo } from 'sileo'
import type { PackageImportResult, Workspace } from '@/entities'
import { api } from '@/services/api'
import { WorkspaceSidebar } from './WorkspaceSidebar'

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

const many = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `w${i}`, name: String.fromCharCode(65 + i), created_at: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
  }) as Workspace)

async function open(count: number, activeId: string | null = null) {
  vi.spyOn(api, 'listWorkspaces').mockResolvedValue(many(count))
  const client = new QueryClient()
  const ui = (id: string | null) => <QueryClientProvider client={client}><WorkspaceSidebar activeId={id} /></QueryClientProvider>
  const { rerender } = render(ui(activeId))
  await screen.findAllByRole('link')
  return { goTo: (id: string | null) => rerender(ui(id)) }
}
const shown = () => screen.getAllByRole('link').map((link) => link.textContent).join('')

test('a long list shows the recent ones, and "All N workspaces" opens the rest in place', async () => {
  await open(9)
  expect(shown()).toBe('DEFGHI')
  expect(screen.getByRole('button', { name: 'New workspace' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Import package…' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'All 9 workspaces', expanded: false }))
  expect(shown()).toBe('ABCDEFGHI')
  expect(screen.getByRole('button', { name: 'Import package…' })).toBeVisible()

  fireEvent.click(screen.getByRole('button', { name: 'Show fewer', expanded: true }))
  expect(shown()).toBe('DEFGHI')
})

test('picking one from the full list folds it, keeps the picked one listed and the keyboard on it', async () => {
  const { goTo } = await open(9)
  fireEvent.click(screen.getByRole('button', { name: 'All 9 workspaces' }))
  const picked = screen.getByRole('link', { name: 'B' })
  picked.focus()
  goTo('w1')
  expect(shown()).toBe('BEFGHI')
  expect(screen.getByRole('link', { name: 'B' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('link', { name: 'B' })).toHaveFocus()
  goTo(null) // off to the Library: it stays among the recent ones
  expect(shown()).toBe('BEFGHI')
})

test('a short list shows whole, with no toggle', async () => {
  await open(7)
  expect(shown()).toBe('ABCDEFG')
  expect(screen.queryByRole('button', { name: /^All / })).toBeNull()
  expect(screen.getByRole('button', { name: 'Import package…' })).toBeVisible()
})

test('an import still says how it ended when the list folds meanwhile', async () => {
  let fail!: (error: Error) => void
  vi.spyOn(api, 'importPackage').mockReturnValue(new Promise<PackageImportResult>((_, reject) => (fail = reject)))
  const toast = vi.spyOn(sileo, 'error').mockReturnValue('')
  const { goTo } = await open(9)
  fireEvent.click(screen.getByRole('button', { name: 'All 9 workspaces' }))
  fireEvent.change(screen.getByLabelText('Package file'), { target: { files: [new File(['x'], 'a.paperlab')] } })
  await waitFor(() => expect(api.importPackage).toHaveBeenCalled())
  goTo('w1')
  fail(new Error('no'))
  await waitFor(() => expect(toast).toHaveBeenCalled())
})

test('the list has folded by the time the rail measures where its highlight goes', async () => {
  vi.spyOn(api, 'listWorkspaces').mockResolvedValue(many(9))
  const measured: string[] = []
  // Stands in for NavRail, which measures the current row in a layout effect when the current page changes.
  function Rail({ id }: { id: string | null }) {
    useLayoutEffect(() => {
      measured.push([...document.querySelectorAll('a')].map((link) => link.textContent).join(''))
    }, [id])
    return <WorkspaceSidebar activeId={id} />
  }
  const client = new QueryClient()
  const ui = (id: string | null) => <QueryClientProvider client={client}><Rail id={id} /></QueryClientProvider>
  const { rerender } = render(ui(null))
  fireEvent.click(await screen.findByRole('button', { name: 'All 9 workspaces' }))
  rerender(ui('w1'))
  expect(measured.at(-1)).toBe('BEFGHI')
})

test('picking the workspace already open folds the list too', async () => {
  await open(9, 'w1')
  fireEvent.click(screen.getByRole('button', { name: 'All 9 workspaces' }))
  fireEvent.click(screen.getByRole('link', { name: 'B' }))
  expect(shown()).toBe('BEFGHI')
})

test('a rename left half typed when the list folds is over, not waiting for the next time it opens', async () => {
  const { goTo } = await open(9)
  fireEvent.click(screen.getByRole('button', { name: 'All 9 workspaces' }))
  fireEvent.pointerDown(screen.getAllByRole('button', { name: 'Workspace actions' })[0])
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Workspace name' }), { target: { value: 'A new' } })
  goTo('w8')
  fireEvent.click(screen.getByRole('button', { name: 'All 9 workspaces' }))
  expect(screen.queryByRole('textbox', { name: 'Workspace name' })).toBeNull()
  expect(shown()).toBe('ABCDEFGHI')
})
