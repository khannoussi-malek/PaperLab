import { describe, expect, it } from 'vitest'
import { fitText, type Measure } from './fitText'

// One unit per character at size 1, so a line's width is its length times the size.
const perChar: Measure = (text, size) => Array.from(text).length * size

describe('fitText', () => {
  it('keeps one line at the largest size that fits', () => {
    expect(fitText('Li', 100, 40, 10, perChar)).toEqual({ size: 40, lines: ['Li'] })
    expect(fitText('abcdef', 30, 10, 2, perChar)).toEqual({ size: 5, lines: ['abcdef'] })
  })

  it('breaks at a space into two lines once no one-line size fits down to the minimum', () => {
    const fit = fitText('aaaa bbbb', 50, 10, 8, perChar)
    expect(fit).toEqual({ size: 10, lines: ['aaaa', 'bbbb'] })
  })

  it('breaks inside a word when there is no space', () => {
    const fit = fitText('abcdefghijkl', 50, 10, 8, perChar)
    expect(fit).toEqual({ size: 8, lines: ['abcdef', 'ghijkl'] })
  })

  it('cuts with an ellipsis only at the minimum size, and every line fits', () => {
    const text = 'x'.repeat(120)
    const fit = fitText(text, 50, 10, 4, perChar)
    expect(fit.size).toBe(4)
    expect(fit.lines).toHaveLength(2)
    expect(fit.lines[1].endsWith('…')).toBe(true)
    for (const line of fit.lines) expect(perChar(line, fit.size)).toBeLessThanOrEqual(50)
  })

  it('never returns more than two lines, and none wider than the limit', () => {
    const fit = fitText('one two three four five six seven eight nine ten', 60, 10, 5, perChar)
    expect(fit.lines.length).toBeLessThanOrEqual(2)
    for (const line of fit.lines) expect(perChar(line, fit.size)).toBeLessThanOrEqual(60)
  })

  it('cuts by whole characters, never splitting a surrogate pair', () => {
    const fit = fitText('😀'.repeat(40), 20, 10, 10, perChar)
    for (const line of fit.lines) expect(line).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/)
  })
})
