// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import * as queries from '@/services/queries'
import { ReadingContextBanner } from './ReadingContextBanner'

afterEach(() => vi.restoreAllMocks())

const context = (over: object) => ({ workspace_id: 'w1', workspace_name: 'Alpha', priority: null, note: null, stage2_status: null, ...over })
const show = (contexts: unknown[]) => {
  vi.spyOn(queries, 'useReadingContext').mockReturnValue({ data: { contexts } } as ReturnType<typeof queries.useReadingContext>)
  return render(<ReadingContextBanner paperId="p1" />)
}

test('a workspace that says nothing about the paper takes no room', () => {
  expect(show([context({})]).container).toBeEmptyDOMElement()
})

test('every workspace with a priority or a note is named, each with what it says', () => {
  show([
    context({ priority: 2, note: 'Reads well' }),
    context({ workspace_id: 'w2', workspace_name: 'Beta' }),
    context({ workspace_id: 'w3', workspace_name: 'Gamma', priority: 0 }),
  ])
  expect(document.querySelector('.reading-context-banner')).toHaveTextContent('Why this paper is here: Alpha · Priority 2 · Reads wellGamma · Priority 0')
  expect(screen.getByRole('link', { name: 'Alpha' })).toHaveAttribute('href', '#/workspaces/w1?tab=screening')
})
