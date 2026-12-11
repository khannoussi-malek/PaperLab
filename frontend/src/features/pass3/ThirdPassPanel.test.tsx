// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Paper } from '@/entities'
import { ThirdPassPanel } from './ThirdPassPanel'

vi.mock('./NuggetsSection', () => ({ NuggetsSection: () => <section aria-label="Nuggets" /> }))
vi.mock('./LinksSection', () => ({ LinksSection: () => <section aria-label="Links" /> }))
vi.mock('./HandoutButton', () => ({ HandoutButton: () => <button>Handout</button> }))
vi.mock('./OpenProblemsSection', () => ({ OpenProblemsSection: () => <section aria-label="Open problems" /> }))
vi.mock('./LaterWorkSection', () => ({ LaterWorkSection: () => <section aria-label="Someone may have worked on this" /> }))
vi.mock('./ReadingTallySection', () => ({ ReadingTallySection: () => <details>How you checked the AI here</details> }))

it('keeps Nuggets in view and folds the rest: handout, links, open problems, later work, the tally', () => {
  render(<ThirdPassPanel paperId="p1" paper={{ status: 'ready' } as Paper} onJump={vi.fn()} onWriteNugget={vi.fn()} more={<p>guide</p>} footer={<p>footer</p>} />)
  const panel = screen.getByRole('complementary', { name: 'Third pass' })
  expect(panel.textContent).toContain('Turn what you read into pieces you can reuse')
  expect(screen.getByRole('region', { name: 'Nuggets' })).toBeVisible()
  const fold = screen.getByText('More for this pass').closest('details')!
  for (const name of ['Links', 'Open problems', 'Someone may have worked on this']) expect(within(fold).getByRole('region', { name })).toBeTruthy()
  expect(within(fold).getByRole('button', { name: 'Handout' })).toBeTruthy()
  expect(within(fold).getByText('How you checked the AI here')).toBeTruthy()
  expect(within(fold).getByText('guide')).not.toBeVisible()
  expect(panel.lastElementChild?.textContent).toBe('footer')
})
