// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Profile } from '@/entities'
import { api, ApiError } from '@/services/api'
import { keys } from '@/services/queries'
import { ProfileSettings } from './ProfileSettings'

vi.mock('sileo', () => ({ sileo: { success: vi.fn(), error: vi.fn() } }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const PERSON_ID = 'ab'.repeat(62) + 'c' // the full person ID is 125 characters
const profile = (over: Partial<Profile> = {}): Profile => ({
  person_id: PERSON_ID,
  short_id: 'ABCD-EFGH-JKLM-NPQR',
  name: 'Malek Khannoussi',
  affiliation: null,
  field: null,
  orcid: null,
  has_photo: false,
  card_style: 'index_card',
  updated_at: '2027-01-01T10:00:00Z',
  ...over,
})

function renderSettings(initial: Profile = profile()) {
  vi.spyOn(api, 'profile').mockResolvedValue(initial)
  vi.spyOn(api, 'photoDataUri').mockResolvedValue(null)
  vi.spyOn(api, 'qrSvg').mockResolvedValue('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><rect width="1" height="1"/></svg>')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <ProfileSettings />
    </QueryClientProvider>,
  )
  return client
}

test('there are six card styles to choose from', async () => {
  renderSettings()
  for (const name of ['Index card', 'Reading pattern', 'First page', 'Blueprint', 'Book cover', 'Citation graph']) {
    expect(await screen.findByRole('radio', { name })).toBeInTheDocument()
  }
})

test('choosing a card style saves it at once, and the choice shows', async () => {
  renderSettings()
  const update = vi.spyOn(api, 'updateProfile').mockResolvedValue(profile({ card_style: 'reading_pattern' }))
  fireEvent.click(await screen.findByRole('radio', { name: 'Reading pattern' }))
  await waitFor(() => expect(update).toHaveBeenCalledWith({ card_style: 'reading_pattern' }))
  expect(await screen.findByRole('radio', { name: 'Reading pattern' })).toBeChecked()
})

test('choosing Book cover saves book_cover', async () => {
  renderSettings()
  const update = vi.spyOn(api, 'updateProfile').mockResolvedValue(profile({ card_style: 'book_cover' }))
  fireEvent.click(await screen.findByRole('radio', { name: 'Book cover' }))
  await waitFor(() => expect(update).toHaveBeenCalledWith({ card_style: 'book_cover' }))
})

test('Copy ID copies the full person ID, not the short code', async () => {
  renderSettings()
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  fireEvent.click(await screen.findByRole('button', { name: 'Copy ID' }))
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(PERSON_ID))
  expect(PERSON_ID).toHaveLength(125)
})

test('a save error is shown and the typed text stays', async () => {
  renderSettings()
  vi.spyOn(api, 'updateProfile').mockRejectedValue(new Error('The server is busy.'))
  const name = await screen.findByLabelText('Name')
  fireEvent.change(name, { target: { value: 'Ada Lovelace' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('The server is busy.')).toBeInTheDocument()
  expect(screen.getByLabelText('Name')).toHaveValue('Ada Lovelace')
})

test('a refused ORCID iD says what a valid one looks like', async () => {
  renderSettings()
  vi.spyOn(api, 'updateProfile').mockRejectedValue(new ApiError('bad_orcid', 422, { detail: 'bad_orcid' }))
  fireEvent.change(await screen.findByLabelText('ORCID iD'), { target: { value: '0000-0000-0000-0000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText("That isn't a valid ORCID iD. It looks like 0000-0002-1825-0097.")).toBeInTheDocument()
})

test('the short ID is shown with the phone-comparison sentence', async () => {
  renderSettings()
  expect((await screen.findAllByText('ABCD-EFGH-JKLM-NPQR')).length).toBeGreaterThan(0)
  expect(screen.getByText(/Compare this short code by phone or in person/)).toBeInTheDocument()
})

test('with no name the card reads "Your name"', async () => {
  renderSettings(profile({ name: null }))
  expect((await screen.findAllByRole('img', { name: /Your name/ })).length).toBeGreaterThan(0)
})

test('restoring an ID fills the form with the restored details, so Save cannot put the old ones back', async () => {
  const client = renderSettings()
  const restored = profile({ name: 'Ada Lovelace', orcid: '0000-0002-1825-0097' })
  client.setQueryData(keys.hitHistory('w', 'h'), [])
  vi.spyOn(api, 'restore').mockResolvedValue(restored)
  vi.mocked(api.profile).mockResolvedValue(restored)
  fireEvent.click(await screen.findByRole('button', { name: 'Restore an ID…' }))
  fireEvent.change(screen.getByLabelText('ID file'), { target: { files: [new File(['x'], 'id.paperlab-id')] } })
  fireEvent.change(screen.getByLabelText('Backup passphrase'), { target: { value: 'correct horse battery' } })
  fireEvent.click(screen.getByRole('button', { name: 'Restore this ID' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByLabelText('Name')).toHaveValue('Ada Lovelace')
  expect(screen.getByLabelText('ORCID iD')).toHaveValue('0000-0002-1825-0097')
  expect(client.getQueryState(keys.hitHistory('w', 'h'))?.isInvalidated).toBe(true)
})

test('choosing a style keeps what is typed in the form but not saved', async () => {
  renderSettings()
  vi.spyOn(api, 'updateProfile').mockResolvedValue(profile({ card_style: 'blueprint', updated_at: '2027-01-01T11:00:00Z' }))
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Half typed' } })
  fireEvent.click(screen.getByRole('radio', { name: 'Blueprint' }))
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Blueprint' })).toBeChecked())
  expect(screen.getByLabelText('Name')).toHaveValue('Half typed')
})

test('the photo stays on the card while it is read again, and goes when it is removed', async () => {
  const client = renderSettings(profile({ has_photo: true }))
  const photo = 'data:image/jpeg;base64,AAAA'
  const shown = () => document.querySelectorAll('image').length
  vi.mocked(api.photoDataUri).mockResolvedValue(photo)
  await client.refetchQueries({ queryKey: keys.profilePhoto('2027-01-01T10:00:00Z') })
  await waitFor(() => expect(shown()).toBeGreaterThan(0))
  const readAgain = vi.mocked(api.photoDataUri).mockClear().mockReturnValue(new Promise(() => {}))
  act(() => void client.setQueryData(keys.profile, profile({ has_photo: true, updated_at: '2027-01-01T11:00:00Z' })))
  await waitFor(() => expect(readAgain).toHaveBeenCalled())
  expect(shown()).toBeGreaterThan(0)
  act(() => void client.setQueryData(keys.profile, profile({ has_photo: false, updated_at: '2027-01-01T12:00:00Z' })))
  await waitFor(() => expect(shown()).toBe(0))
})
