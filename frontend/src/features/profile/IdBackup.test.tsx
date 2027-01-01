// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { api, ApiError } from '@/services/api'
import { IdBackup } from './IdBackup'

vi.mock('sileo', () => ({ sileo: { success: vi.fn(), error: vi.fn() } }))

afterEach(() => {
  vi.restoreAllMocks()
})

const PASS = 'correct horse battery'

function renderBackup() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <IdBackup />
    </QueryClientProvider>,
  )
}

const backupButton = () => screen.getByRole('button', { name: 'Download backup' })

test('the backup button stays off until two matching passphrases of 12 or more characters', async () => {
  renderBackup()
  const [first, second] = screen.getAllByLabelText(/passphrase/i)
  expect(backupButton()).toBeDisabled()
  fireEvent.change(first, { target: { value: PASS } })
  fireEvent.change(second, { target: { value: PASS + 'x' } })
  expect(backupButton()).toBeDisabled()
  fireEvent.change(second, { target: { value: PASS } })
  expect(backupButton()).toBeEnabled()
  fireEvent.change(first, { target: { value: 'short' } })
  fireEvent.change(second, { target: { value: 'short' } })
  expect(backupButton()).toBeDisabled()
})

test('the passphrase fields are empty after a failed backup, and no error shows the passphrase', async () => {
  renderBackup()
  vi.spyOn(api, 'backup').mockRejectedValue(new Error('Could not lock the ID.'))
  const [first, second] = screen.getAllByLabelText(/passphrase/i)
  fireEvent.change(first, { target: { value: PASS } })
  fireEvent.change(second, { target: { value: PASS } })
  fireEvent.click(backupButton())
  expect(await screen.findByText('Could not lock the ID.')).toBeInTheDocument()
  expect(screen.getAllByLabelText(/passphrase/i)[0]).toHaveValue('')
  expect(screen.getAllByLabelText(/passphrase/i)[1]).toHaveValue('')
  expect(document.body.textContent).not.toContain(PASS)
})

test('a wrong passphrase on restore says the current ID is unchanged, and never shows the passphrase', async () => {
  renderBackup()
  vi.spyOn(api, 'restore').mockRejectedValue(new ApiError('backup_not_opened', 422, { detail: 'backup_not_opened' }))
  fireEvent.click(screen.getByRole('button', { name: 'Restore an ID…' }))
  const dialog = await screen.findByRole('dialog')
  const file = new File(['x'], 'id.paperlab-id')
  fireEvent.change(within(dialog).getByLabelText(/file/i), { target: { files: [file] } })
  fireEvent.change(within(dialog).getByLabelText(/passphrase/i), { target: { value: PASS } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Restore this ID' }))
  expect(
    await screen.findByText("That passphrase doesn't open this file. Your current ID is unchanged."),
  ).toBeInTheDocument()
  expect(document.body.textContent).not.toContain(PASS)
})

test('restoring is not sent until the confirm button in the dialog is pressed', async () => {
  renderBackup()
  const restore = vi.spyOn(api, 'restore').mockResolvedValue({} as never)
  fireEvent.click(screen.getByRole('button', { name: 'Restore an ID…' }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent('This replaces the ID on this computer. Your papers, notes and history stay.')
  expect(restore).not.toHaveBeenCalled()
})
