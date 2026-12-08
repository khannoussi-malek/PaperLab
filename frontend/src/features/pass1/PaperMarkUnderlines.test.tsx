// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PaperMark } from '@/entities'
import { PaperMarkUnderlines } from './PaperMarkUnderlines'

const mark = (over: Partial<PaperMark>): PaperMark => ({
  id: 'k',
  category: 'claim',
  quote: 'The model reaches ninety percent accuracy on the benchmark.',
  page: 3,
  bbox: [[10, 10, 200, 20]],
  chunk_id: 'c1',
  section_chunk_id: 's1',
  state: 'kept',
  recoloured: false,
  ...over,
})
const KEPT = mark({ id: 'k', state: 'kept' })
const SUGGESTED = mark({ id: 's', state: 'suggested', category: 'evidence' })

beforeEach(() => localStorage.clear())

describe('PaperMarkUnderlines', () => {
  it('kept is solid, suggested dashed', () => {
    const { container } = render(<PaperMarkUnderlines marks={[KEPT, SUGGESTED]} scale={1} onOpen={vi.fn()} />)
    const kept = container.querySelector<HTMLElement>('[data-mark-id="k"]')!
    const suggested = container.querySelector<HTMLElement>('[data-mark-id="s"]')!
    expect(kept.style.borderBottomStyle).toBe('solid')
    expect(suggested.style.borderBottomStyle).toBe('dashed')
    expect(suggested.title).toBe('Evidence · AI · suggested')
  })

  it('never a background fill', () => {
    const { container } = render(<PaperMarkUnderlines marks={[KEPT, SUGGESTED]} scale={1} onOpen={vi.fn()} />)
    for (const el of container.querySelectorAll<HTMLElement>('[data-mark-id]')) {
      expect(el.style.backgroundColor).toBe('')
      expect(el.style.background).toBe('')
    }
  })

  it('hidden when the layer is off', () => {
    localStorage.setItem('paperlab.marksLayer', 'off')
    const { container } = render(<PaperMarkUnderlines marks={[KEPT]} scale={1} onOpen={vi.fn()} />)
    expect(container.querySelector('[data-mark-id]')).toBeNull()
  })

  it('click opens the tab on that mark', () => {
    const onOpen = vi.fn()
    const { container } = render(<PaperMarkUnderlines marks={[SUGGESTED]} scale={1} onOpen={onOpen} />)
    fireEvent.click(container.querySelector('[data-mark-id="s"]')!)
    expect(onOpen).toHaveBeenCalledWith(SUGGESTED)
  })
})
