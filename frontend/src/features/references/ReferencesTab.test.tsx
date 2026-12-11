// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ReferencesTab } from './ReferencesTab'

const useReferences = vi.fn((..._args: unknown[]) => ({ data: undefined, isError: false }))
vi.mock('@/services/queries', () => ({
  useReferences: (...args: unknown[]) => useReferences(...args),
  useRefreshReferences: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}))

it('Similar is a third choice beside Cited and Citing, and shows what it is given', () => {
  const onShowSimilar = vi.fn()
  const { rerender } = render(<ReferencesTab paperId="p1" active similar={<p>similar papers</p>} showSimilar={false} onShowSimilar={onShowSimilar} />)
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Cited', 'Citing', 'Similar'])
  expect(screen.queryByText('similar papers')).toBeNull()
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Similar' }))
  expect(onShowSimilar).toHaveBeenCalledWith(true)

  rerender(<ReferencesTab paperId="p1" active similar={<p>similar papers</p>} showSimilar onShowSimilar={onShowSimilar} />)
  expect(screen.getByText('similar papers')).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Similar' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.queryByText(/What this paper cites/)).toBeNull()
  // Semantic Scholar's references are not asked for while Similar is shown.
  expect(useReferences).toHaveBeenLastCalledWith('p1', 'cites', false)

  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Citing' }))
  expect(onShowSimilar).toHaveBeenLastCalledWith(false)
})

it('without a Similar node there are only Cited and Citing', () => {
  render(<ReferencesTab paperId="p1" active />)
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Cited', 'Citing'])
})
