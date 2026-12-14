// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
