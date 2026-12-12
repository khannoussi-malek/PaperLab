// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { AddPapersMenu } from './AddPapersMenu'

vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
afterEach(() => vi.restoreAllMocks())

function setup(props: Partial<React.ComponentProps<typeof AddPapersMenu>> = {}) {
  const onUpload = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AddPapersMenu isPending={false} onUpload={onUpload} {...props} />
    </QueryClientProvider>,
  )
  return { onUpload }
}

const openMenu = () => fireEvent.pointerDown(screen.getByRole('button', { name: 'Add papers' }), { button: 0, ctrlKey: false })
const itemNames = () => screen.getAllByRole('menuitem').map((item) => item.querySelector('[data-item-label]')?.textContent)

test('in the library it offers upload, find and Zotero, each with a line saying what it does', () => {
  setup()
  openMenu()
  expect(itemNames()).toEqual(['Upload PDFs', 'Find by DOI or title', 'Import from Zotero'])
  expect(screen.getByRole('menuitem', { name: /^Upload PDFs/ })).toHaveTextContent('From your computer')
})

test('in a workspace Add from library comes first, and is off when the workspace is read-only', () => {
  const onAddFromLibrary = vi.fn()
  setup({ workspaceId: 'w1', onAddFromLibrary })
  openMenu()
  expect(itemNames()[0]).toBe('Add from library')
  fireEvent.click(screen.getByRole('menuitem', { name: /^Add from library/ }))
  expect(onAddFromLibrary).toHaveBeenCalled()
})

test('read-only disables Add from library', () => {
  setup({ workspaceId: 'w1', onAddFromLibrary: vi.fn(), readOnly: true })
  openMenu()
  const item = screen.getByRole('menuitem', { name: /^Add from library/ })
  expect(item).toHaveAttribute('aria-disabled', 'true')
  expect(item).toHaveTextContent('read-only')
})

test('Upload PDFs opens the file picker, and picked files are handed over', () => {
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
  const { onUpload } = setup()
  openMenu()
  fireEvent.click(screen.getByRole('menuitem', { name: /^Upload PDFs/ }))
  expect(click).toHaveBeenCalledTimes(1)
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!
  const file = new File(['%PDF'], 'a.pdf', { type: 'application/pdf' })
  fireEvent.change(input, { target: { files: [file] } })
  expect(onUpload).toHaveBeenCalledWith([file])
})

test('Find and Zotero open their dialogs', () => {
  setup()
  openMenu()
  fireEvent.click(screen.getByRole('menuitem', { name: /^Find by DOI or title/ }))
  expect(screen.getByRole('dialog', { name: 'Find papers' })).toBeTruthy()
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  openMenu()
  fireEvent.click(screen.getByRole('menuitem', { name: /^Import from Zotero/ }))
  expect(screen.getByRole('dialog', { name: 'Import from Zotero' })).toBeTruthy()
})

test('while uploading the button says so', () => {
  setup({ isPending: true })
  expect(screen.getByRole('button', { name: 'Add papers' })).toHaveTextContent('Uploading…')
})

test('while uploading, Upload PDFs is off but the other ways in still work', () => {
  setup({ isPending: true })
  openMenu()
  expect(screen.getByRole('menuitem', { name: /^Upload PDFs/ })).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('menuitem', { name: /^Find by DOI or title/ })).not.toHaveAttribute('aria-disabled')
})
