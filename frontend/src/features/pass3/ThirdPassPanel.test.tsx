// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Paper } from '@/entities'
import { ThirdPassPanel } from './ThirdPassPanel'

vi.mock('./NuggetsSection', () => ({ NuggetsSection: () => <section aria-label="Nuggets" /> }))
vi.mock('./HandoutButton', () => ({ HandoutButton: () => <button>Handout</button> }))
vi.mock('./OpenProblemsSection', () => ({ OpenProblemsSection: () => <section aria-label="Open problems" /> }))
vi.mock('./LaterWorkSection', () => ({ LaterWorkSection: () => <section aria-label="Someone may have worked on this" /> }))
vi.mock('./ReadingTallySection', () => ({ ReadingTallySection: () => <details>How you checked the AI here</details> }))

it('starts with the rebuild, then nuggets; the fold goes from open problems to the handout', () => {
  render(<ThirdPassPanel paperId="p1" paper={{ status: 'ready' } as Paper} onJump={vi.fn()} onWriteNugget={vi.fn()} rebuild={<p>rebuild row</p>} more={<p>guide</p>} footer={<p>footer</p>} />)
  const panel = screen.getByRole('complementary', { name: 'Third pass' })
  expect(panel.textContent).toMatch(/^Rebuild the paper without looking at it.*rebuild row/)
  expect(screen.getByRole('region', { name: 'Nuggets' })).toBeVisible()
  const fold = screen.getByText('More: open problems, handout, guide').closest('details')!
  const names = [...fold.querySelectorAll('[aria-label], button')].map((el) => el.getAttribute('aria-label') ?? el.textContent)
  expect(names).toEqual(['Open problems', 'Someone may have worked on this', 'Handout'])
  expect(within(fold).getByText('How you checked the AI here')).toBeTruthy()
  expect(within(fold).getByText('guide')).not.toBeVisible()
  expect(panel.lastElementChild?.textContent).toBe('footer')
})
