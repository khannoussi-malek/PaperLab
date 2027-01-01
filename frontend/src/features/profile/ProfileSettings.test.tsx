// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Profile } from '@/entities'
import { api, ApiError } from '@/services/api'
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
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProfileSettings />
    </QueryClientProvider>,
  )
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
