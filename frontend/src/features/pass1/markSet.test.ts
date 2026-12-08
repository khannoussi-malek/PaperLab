import { describe, expect, it } from 'vitest'
import type { components } from '@/entities/schema'
import { MARK_SET, markColor, markLabel } from './markSet'

describe('markSet', () => {
  it('keys match the backend category union, in its order', () => {
    const backend: components['schemas']['MarkOut']['category'][] = ['question', 'claim', 'evidence', 'assumption']
    expect(MARK_SET.map((mark) => mark.key)).toEqual(backend)
  })

  it('gives each category its label and a distinct colour', () => {
    expect(MARK_SET.map((mark) => markLabel(mark.key))).toEqual(['Research question', 'Claim', 'Evidence', 'Assumption'])
    const colours = MARK_SET.map((mark) => markColor(mark.key))
    expect(new Set(colours).size).toBe(4)
    expect(colours).not.toContain('#7c3aed') // violet means AI
  })
})
