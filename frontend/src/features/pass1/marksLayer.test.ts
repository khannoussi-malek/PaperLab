// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { loadMarksLayer, MARKS_LAYER_KEY, useMarksLayer } from './marksLayer'

beforeEach(() => localStorage.clear())

describe('loadMarksLayer', () => {
  it('is on unless the reader turned it off', () => {
    expect(loadMarksLayer(localStorage)).toBe(true)
    localStorage.setItem(MARKS_LAYER_KEY, 'off')
    expect(loadMarksLayer(localStorage)).toBe(false)
    expect(loadMarksLayer(undefined)).toBe(true)
  })
})

describe('useMarksLayer', () => {
  it('persists the switch to paperlab.marksLayer', () => {
    const { result } = renderHook(() => useMarksLayer())
    expect(result.current[0]).toBe(true)
    act(() => result.current[1](false))
    expect(localStorage.getItem('paperlab.marksLayer')).toBe('off')
    expect(result.current[0]).toBe(false)
  })
})
