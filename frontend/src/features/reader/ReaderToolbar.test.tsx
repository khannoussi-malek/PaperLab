// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import type { Paper } from '@/entities'
import { ReaderToolbar } from './ReaderToolbar'

vi.mock('./PaperDetailsDialog', () => ({
  PaperDetailsDialog: ({ onClose }: { onClose: () => void }) => <div role="dialog" aria-label="Edit details"><button onClick={onClose}>Cancel</button></div>,
}))
vi.mock('@/components/mode-toggle', () => ({ ModeToggle: () => null }))

const paper = (extra: Partial<Paper> = {}) =>
  ({ title: 'T', source_type: 'journal_article', peer_reviewed: 'true', evidence_access: 'full_text', ...extra }) as Paper

function toolbar(props: Partial<ComponentProps<typeof ReaderToolbar>> = {}) {
  const calls = { onCaptureChange: vi.fn(), onDrawingFigureChange: vi.fn(), onOpenReading: vi.fn() }
  render(
    <ReaderToolbar paper={paper()} zoomIndex={0} onZoomChange={vi.fn()} capturing={false} drawingFigure={false} {...calls}
      lensItems={<DropdownMenuItem>Show sections</DropdownMenuItem>} tagItems={<DropdownMenuItem>Tags (2)</DropdownMenuItem>} {...props} />,
  )
  return calls
}
const tools = () => screen.getByRole('button', { name: 'Tools' })
async function openTools() {
  fireEvent.pointerDown(tools())
  return within(await screen.findByRole('menu'))
}

it('keeps the bar to the title, the reading state, zoom and one Tools menu', () => {
  toolbar()
  expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
    'Reading: Not started', 'Zoom out', 'Zoom in', 'Tools',
  ])
})

it('holds the tools in the menu, in order', async () => {
  toolbar()
  const menu = await openTools()
  expect(menu.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'Show sections', 'Capture table', 'Note on figure', 'Edit details…', 'Tags (2)',
  ])
})

it('offers only what works without a PDF', async () => {
  toolbar({ paper: paper({ has_pdf: false }) })
  expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull()
  const menu = await openTools()
  expect(menu.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Edit details…', 'Tags (2)'])
})

it.each([
  ['Capture table', 'onCaptureChange', { capturing: true }],
  ['Note on figure', 'onDrawingFigureChange', { drawingFigure: true }],
] as const)('%s is switched on from the menu, and off from the bar, which hands the keyboard to Tools', async (name, call, on) => {
  const off = toolbar()
  fireEvent.click((await openTools()).getByRole('menuitem', { name }))
  expect(off[call]).toHaveBeenCalledWith(true)
  document.body.innerHTML = ''

  const calls = toolbar(on)
  const pressed = screen.getByRole('button', { name, pressed: true })
  fireEvent.click(pressed)
  expect(calls[call]).toHaveBeenCalledWith(false)
  await waitFor(() => expect(tools()).toHaveFocus())
})

it('Edit details opens the dialog, and closing it hands the keyboard back to Tools', async () => {
  toolbar()
  fireEvent.click((await openTools()).getByRole('menuitem', { name: 'Edit details…' }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Edit details' })).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog', { name: 'Edit details' })).toBeNull()
  await waitFor(() => expect(tools()).toHaveFocus())
})

it('a lens that is on shows in the bar', () => {
  toolbar({ lensControl: <span>lens picker</span> })
  expect(screen.getByText('lens picker').closest('header')).not.toBeNull()
})

it('labels only an unusual paper, and lets the title take the room that is left', () => {
  toolbar()
  expect(document.querySelectorAll('[data-slot="badge"]')).toHaveLength(0)
  expect(screen.getByRole('heading', { level: 1 }).className).toContain('flex-1')
  document.body.innerHTML = ''
  toolbar({ paper: paper({ source_type: 'preprint', peer_reviewed: 'false' }) })
  expect([...document.querySelectorAll('[data-slot="badge"]')].map((b) => b.textContent)).toEqual(['Preprint'])
})

it('the reading chip says where the reader is and opens the Read tab', () => {
  const calls = toolbar({ paper: paper({ reading_pass: 1, triage: 'later' }) })
  screen.getByRole('button', { name: 'Reading: Pass 1 · Later' }).click()
  expect(calls.onOpenReading).toHaveBeenCalled()
})

it('goes back to the page the reader came from, named after it', () => {
  toolbar({ back: { href: '#/notes', label: 'Notes' } })
  expect(screen.getByRole('link', { name: '← Notes' })).toHaveAttribute('href', '#/notes')
})

it('on a phone, a button opens the side panel', () => {
  const onOpenPanel = vi.fn()
  toolbar({ onOpenPanel })
  fireEvent.click(screen.getByRole('button', { name: 'Notes, chat and more' }))
  expect(onOpenPanel).toHaveBeenCalledOnce()
})
