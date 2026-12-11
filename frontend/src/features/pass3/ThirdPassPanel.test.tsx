// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Paper } from '@/entities'
import { ThirdPassPanel } from './ThirdPassPanel'

vi.mock('./NuggetsSection', () => ({ NuggetsSection: () => <section aria-label="Nuggets" /> }))
vi.mock('./LinksSection', () => ({ LinksSection: () => <section aria-label="Links" /> }))
vi.mock('./HandoutButton', () => ({ HandoutButton: () => <button>Handout</button> }))
vi.mock('./OpenProblemsSection', () => ({ OpenProblemsSection: () => <section aria-label="Open problems" /> }))
vi.mock('./LaterWorkSection', () => ({ LaterWorkSection: () => <section aria-label="Someone may have worked on this" /> }))
vi.mock('./ReadingTallySection', () => ({ ReadingTallySection: () => <details>How you checked the AI here</details> }))

it('names the pass and holds the Nuggets, Links and Open problems sections', () => {
  render(<ThirdPassPanel paperId="p1" paper={{ status: 'ready' } as Paper} onJump={vi.fn()} onWriteNugget={vi.fn()} />)
  const panel = screen.getByRole('complementary', { name: 'Third pass' })
  expect(panel.textContent).toContain('Turn what you read into pieces you can reuse')
  expect(screen.getByRole('region', { name: 'Nuggets' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Links' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Open problems' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Someone may have worked on this' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Handout' })).toBeTruthy()
  expect(panel.lastElementChild?.textContent).toBe('How you checked the AI here')
})
