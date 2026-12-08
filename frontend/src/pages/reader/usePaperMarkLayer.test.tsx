// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PaperMark } from '@/entities'
import { usePaperMarkLayer } from './usePaperMarkLayer'

const MARK: PaperMark = {
  id: 'm1',
  category: 'assumption',
  quote: 'The sample is drawn independently from the population.',
  page: 4,
  bbox: [[5, 6, 300, 16]],
  chunk_id: 'c1',
  section_chunk_id: 's1',
  state: 'suggested',
  recoloured: false,
}
vi.mock('@/services/queries/marks', () => ({ usePaperMarks: () => ({ data: { marks: [MARK], sections: [] } }) }))

beforeEach(() => localStorage.clear())

describe('usePaperMarkLayer', () => {
  it('opening a mark shows the First pass tab and focuses its row', () => {
    const showTab = vi.fn()
    const { result } = renderHook(() => usePaperMarkLayer('p1', showTab, vi.fn()))
    act(() => result.current.openMark(MARK))
    expect(showTab).toHaveBeenCalledWith('pass1')
    expect(result.current.focusRequest).toMatchObject({ id: 'm1' })
    const first = result.current.focusRequest!.nonce
    act(() => result.current.openMark(MARK))
    expect(result.current.focusRequest!.nonce).not.toBe(first) // the same mark clicked again asks again
  })

  it('jumping to a mark flashes its passage on its page', () => {
    const flash = vi.fn()
    const { result } = renderHook(() => usePaperMarkLayer('p1', vi.fn(), flash))
    act(() => result.current.jumpMark(MARK))
    expect(flash).toHaveBeenCalledWith(4, MARK.bbox)
  })
})
