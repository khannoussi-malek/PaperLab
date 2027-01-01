export interface Bar {
  x: number
  y: number
  width: number
  height: number
  color: string
}

const HIGHLIGHTS = ['#facc15', '#60a5fa', '#a78bfa', '#4ade80']
const PLAIN = '#334155'

/** Seeds from the ID so the same person always gets the same pattern. */
function seedOf(personId: string): number {
  let s = 7
  for (const ch of personId) s = (s * 33 + ch.charCodeAt(0)) >>> 0
  return s
}

/** Random numbers from 0 to 1 that are always the same for the same person. */
export function seededRandom(personId: string): () => number {
  let s = seedOf(personId)
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296
}

/** Rows of rounded bars in a width x height box, the way the reading-pattern card draws them. */
export function patternBars(personId: string, width: number, height: number, rows: number): Bar[] {
  const rnd = seededRandom(personId)
  const step = height / rows
  const barHeight = step * 0.45
  const bars: Bar[] = []
  for (let r = 0; r < rows; r++) {
    const y = r * step + (step - barHeight) / 2
    let x = rnd() * width * 0.3
    while (x < width - 2) {
      const len = Math.min(width * (0.12 + rnd() * 0.38), width - x)
      const lit = rnd() < 0.3
      const color = lit ? HIGHLIGHTS[Math.floor(rnd() * HIGHLIGHTS.length)] : PLAIN
      bars.push({ x, y, width: len, height: barHeight, color })
      x += len + width * 0.05
    }
  }
  return bars
}
