import { describe, expect, it } from 'vitest'
import { patternBars } from './pattern'

const ID_A = 'PL-VCDX-2DWC-V5VD-ZADI'
const ID_B = 'PL-7K3M-Q9XD-4TRA-XXXX'

describe('patternBars', () => {
  it('gives the same bars for the same ID', () => {
    expect(patternBars(ID_A, 385, 638, 14)).toEqual(patternBars(ID_A, 385, 638, 14))
  })

  it('gives different bars for different IDs', () => {
    expect(patternBars(ID_A, 385, 638, 14)).not.toEqual(patternBars(ID_B, 385, 638, 14))
  })

  it('keeps every bar inside the box', () => {
    const bars = patternBars(ID_A, 385, 638, 14)
    expect(bars.length).toBeGreaterThan(0)
    for (const b of bars) {
      expect(b.x).toBeGreaterThanOrEqual(0)
      expect(b.y).toBeGreaterThanOrEqual(0)
      expect(b.x + b.width).toBeLessThanOrEqual(385 + 1e-9)
      expect(b.y + b.height).toBeLessThanOrEqual(638 + 1e-9)
    }
  })

  it('draws the requested number of rows', () => {
    const rows = new Set(patternBars(ID_A, 385, 638, 14).map((b) => b.y.toFixed(3)))
    expect(rows.size).toBe(14)
  })
})
