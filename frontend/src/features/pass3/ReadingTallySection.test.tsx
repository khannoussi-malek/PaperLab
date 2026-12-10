// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { ReadingTally } from '@/entities'
import { ReadingTallySection } from './ReadingTallySection'

const useReadingTally = vi.fn()
vi.mock('@/services/queries/readingTally', () => ({ useReadingTally: (id: string | undefined) => useReadingTally(id) }))

const NONE: ReadingTally = {
  questions: 0, checked: 0, checked_with_miss: 0, marks: 0, marks_kept: 0, marks_recoloured: 0, marks_dropped: 0,
  lines_offered: 0, lines_dropped: 0,
}

beforeEach(() => useReadingTally.mockReset().mockReturnValue({ data: undefined }))

const open = () => fireEvent.click(screen.getByText('How you checked the AI here'))

test('closed, it asks for nothing; opened, it fetches this paper', async () => {
  render(<ReadingTallySection paperId="p1" />)
  expect(useReadingTally).not.toHaveBeenCalledWith('p1')
  open()
  await waitFor(() => expect(useReadingTally).toHaveBeenCalledWith('p1'))
})

test('each count comes with its base', async () => {
  useReadingTally.mockReturnValue({
    data: { questions: 5, checked: 3, checked_with_miss: 2, marks: 20, marks_kept: 12, marks_recoloured: 3,
      marks_dropped: 4, lines_offered: 9, lines_dropped: 3 },
  })
  render(<ReadingTallySection paperId="p1" />)
  open()
  expect(await screen.findByText('Quiz: 5 questions asked; 3 answers checked, 2 with something missed or wrong.')).toBeInTheDocument()
  expect(screen.getByText('Highlights: of 20 the AI suggested, you kept 12 (3 recoloured) and dropped 4.')).toBeInTheDocument()
  expect(screen.getByText('Drafts: you dropped 3 of 9 lines offered.')).toBeInTheDocument()
  expect(screen.getByText('Counted from what this paper keeps. Never sent anywhere.')).toBeInTheDocument()
})

test('a part with nothing yet says so', async () => {
  useReadingTally.mockReturnValue({ data: NONE })
  render(<ReadingTallySection paperId="p1" />)
  open()
  expect(await screen.findByText('No quiz yet.')).toBeInTheDocument()
  expect(screen.getByText('No highlights suggested yet.')).toBeInTheDocument()
  expect(screen.getByText('No drafts yet.')).toBeInTheDocument()
})

test('one of each reads in the singular', async () => {
  useReadingTally.mockReturnValue({
    data: { ...NONE, questions: 1, checked: 1, checked_with_miss: 1, marks: 1, marks_kept: 1, lines_offered: 1, lines_dropped: 1 },
  })
  render(<ReadingTallySection paperId="p1" />)
  open()
  expect(await screen.findByText('Quiz: 1 question asked; 1 answer checked, 1 with something missed or wrong.')).toBeInTheDocument()
  expect(screen.getByText('Drafts: you dropped 1 of 1 line offered.')).toBeInTheDocument()
})

test('a load says so, and so does a failure', async () => {
  useReadingTally.mockReturnValue({ data: undefined, isPending: true })
  const { unmount } = render(<ReadingTallySection paperId="p1" />)
  open()
  expect(await screen.findByText('Counting…')).toBeInTheDocument()
  unmount()
  useReadingTally.mockReturnValue({ data: undefined, isPending: false, isError: true })
  render(<ReadingTallySection paperId="p1" />)
  open()
  expect(await screen.findByText("Couldn't count this paper's checks. Close and open to try again.")).toBeInTheDocument()
})

test('closing and opening again fetches again', async () => {
  render(<ReadingTallySection paperId="p1" />)
  const details = screen.getByText('How you checked the AI here').closest('details')!
  open()
  await waitFor(() => expect(useReadingTally).toHaveBeenCalledTimes(1))
  details.open = false
  fireEvent(details, new Event('toggle'))
  open()
  await waitFor(() => expect(useReadingTally).toHaveBeenCalledTimes(2))
})
