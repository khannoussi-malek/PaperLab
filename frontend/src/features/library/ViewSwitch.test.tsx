// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import type { Paper } from '@/entities'
import { afterEach, expect, it, vi } from 'vitest'
import { ViewSwitch, usePaperView } from './ViewSwitch'

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear() })

const paper = (id: string, triage: string | null, status = 'ready') => ({ id, triage, status, chunk_count: 1 }) as unknown as Paper

it('toggles List and Deck, and offers sorting as its own button with the undecided count', () => {
  const onChange = vi.fn()
  render(<ViewSwitch view="triage" onChange={onChange} papers={[paper('a', null), paper('b', 'keep'), paper('c', null)]} />)
  expect(within(screen.getByRole('group', { name: 'Show papers as' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['List', 'Deck'])
  const sort = screen.getByRole('button', { name: 'Sort papers (2)' })
  expect(sort).toHaveAttribute('aria-pressed', 'true')
  expect(sort).toHaveAttribute('data-view-switch', 'triage')
  expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'false')
  fireEvent.click(screen.getByRole('button', { name: 'Deck' }))
  expect(onChange).toHaveBeenCalledWith('deck')
  fireEvent.click(sort)
  expect(onChange).toHaveBeenCalledWith('triage')
})

it('shows no count when nothing is left to sort', () => {
  render(<ViewSwitch view="list" onChange={vi.fn()} papers={[paper('b', 'keep')]} />)
  expect(screen.getByRole('button', { name: 'Sort papers' })).toBeTruthy()
})

it('never restores triage: a stored triage, junk, null or a throwing store reopen on the list; deck is restored', () => {
  localStorage.setItem('k', 'triage')
  expect(renderHook(() => usePaperView('k')).result.current[0]).toBe('list')
  localStorage.setItem('k', 'deck')
  expect(renderHook(() => usePaperView('k')).result.current[0]).toBe('deck')
  localStorage.setItem('k', 'garbage')
  expect(renderHook(() => usePaperView('k')).result.current[0]).toBe('list')
  localStorage.removeItem('k')
  expect(renderHook(() => usePaperView('k')).result.current[0]).toBe('list')
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  expect(renderHook(() => usePaperView('k')).result.current[0]).toBe('list')
})

it('leaving triage ends that scope session', () => {
  sessionStorage.setItem('paperlab-triage-session:library', 'abc')
  const { result } = renderHook(() => usePaperView('k', 'library'))
  act(() => result.current[1]('triage'))
  act(() => result.current[1]('deck'))
  expect(sessionStorage.getItem('paperlab-triage-session:library')).toBeNull()
})

it('Sort papers stands apart from the List / Deck toggle, with its own icon', () => {
  render(<ViewSwitch view="list" onChange={vi.fn()} papers={[paper('a', null)]} />)
  const sort = screen.getByRole('button', { name: 'Sort papers (1)' })
  expect(within(screen.getByRole('group', { name: 'Show papers as' })).queryByRole('button', { name: /Sort/ })).toBeNull()
  expect(sort.querySelector('svg.lucide-list-checks')).not.toBeNull()
})
