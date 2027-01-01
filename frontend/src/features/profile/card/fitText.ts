/** Width in units of `text` set at `size`. */
export type Measure = (text: string, size: number) => number

export interface Fit {
  size: number
  lines: string[]
}

const ELLIPSIS = '…'
const STEP = 0.5 // size steps, in units

// Per-character width in em. The wide Latin glyphs (measured up to 0.95 em in both fonts) get the full width, so the
// estimate never underestimates them; everything else gets a closer average. Pass a real measure for exact fits.
const WIDE = /[A-Z%@mw]/
export const estimateWidth: Measure = (text, size) =>
  Array.from(text).reduce((sum, ch) => sum + (WIDE.test(ch) ? 0.96 : 0.75) * size, 0)

/**
 * The largest size, from maxSize down to minSize, that sets `text` in one line, else in two lines, else cut with an
 * ellipsis at minSize. Lines are split at a space, or inside a word when there is none, and cut by characters.
 */
export function fitText(text: string, maxWidth: number, maxSize: number, minSize: number, measure: Measure): Fit {
  const fits = (s: string, size: number) => measure(s, size) <= maxWidth
  for (let size = maxSize; size >= minSize; size -= STEP) {
    if (fits(text, size)) return { size, lines: [text] }
  }
  for (let size = maxSize; size >= minSize; size -= STEP) {
    const lines = twoLines(Array.from(text), size, fits)
    if (lines) return { size, lines }
  }
  return { size: minSize, lines: cutTwoLines(Array.from(text), minSize, fits) }
}

type Fits = (s: string, size: number) => boolean

/** How many leading characters fit on one line. */
function fittingPrefix(chars: string[], size: number, fits: Fits): number {
  let k = 0
  while (k < chars.length && fits(chars.slice(0, k + 1).join(''), size)) k++
  return k
}

/** The last space at or before `limit` that is not the first character, or -1. */
function spaceAtOrBefore(chars: string[], limit: number): number {
  for (let j = Math.min(limit, chars.length - 1); j > 0; j--) if (chars[j] === ' ') return j
  return -1
}

/** Two lines split at a space where both halves fit; a text with no space is split inside its one word. */
function twoLines(chars: string[], size: number, fits: Fits): string[] | null {
  const k = fittingPrefix(chars, size, fits)
  if (k === 0) return null
  if (!chars.includes(' ')) {
    const rest = chars.slice(k).join('')
    return fits(rest, size) ? [chars.slice(0, k).join(''), rest] : null
  }
  for (let j = Math.min(k, chars.length - 1); j > 0; j--) {
    if (chars[j] !== ' ') continue
    const rest = chars.slice(j + 1).join('')
    if (fits(rest, size)) return [chars.slice(0, j).join(''), rest]
  }
  return null
}

/** At minimum size: the first line at the last fitting space (or inside the word), the second cut with an ellipsis. */
function cutTwoLines(chars: string[], size: number, fits: Fits): string[] {
  const k = fittingPrefix(chars, size, fits)
  const space = spaceAtOrBefore(chars, k)
  const head = space > 0 ? chars.slice(0, space) : chars.slice(0, k)
  const rest = space > 0 ? chars.slice(space + 1) : chars.slice(k)
  let n = 0
  while (n < rest.length && fits(rest.slice(0, n + 1).join('') + ELLIPSIS, size)) n++
  return [head.join(''), rest.slice(0, n).join('') + ELLIPSIS]
}
