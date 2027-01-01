/** The four faces the card sets text in; a Measure uses the one that matches what is drawn. */
export type MeasureFace = 'heading' | 'heading-italic' | 'body' | 'body-bold'

/** Width in units of `text` set at `size` in `face`. */
export type Measure = (text: string, size: number, face?: MeasureFace) => number

export interface Fit {
  size: number
  lines: string[]
}

const ELLIPSIS = '…'
const STEP = 0.5 // size steps, in units

// Estimated width of one character, in em, per class. Each face has its own table, sized from the real font: a
// class value is its widest glyph (the wide MW@ group, the narrow il.,' group) or about 10% over the class average.
interface EmTable {
  narrow: number
  normal: number
  digit: number
  wide: number
  cap: number
}
const TABLES: Record<MeasureFace, EmTable> = {
  heading: { narrow: 0.37, normal: 0.5, digit: 0.55, wide: 0.9, cap: 0.64 },
  'heading-italic': { narrow: 0.35, normal: 0.45, digit: 0.53, wide: 0.88, cap: 0.62 },
  body: { narrow: 0.3, normal: 0.54, digit: 0.63, wide: 0.92, cap: 0.68 },
  'body-bold': { narrow: 0.33, normal: 0.56, digit: 0.64, wide: 0.95, cap: 0.7 },
}

function emOf(ch: string, t: EmTable): number {
  if (/[il.,'’:;!|() ]/.test(ch)) return t.narrow
  if (/[mwMW@%…]/.test(ch)) return t.wide
  if (/\d/.test(ch)) return t.digit
  if (/\p{Lu}/u.test(ch)) return t.cap
  if (/[\p{Ll}\-–]/u.test(ch)) return t.normal
  return 1 // anything else, e.g. Arabic or CJK, gets a full em
}

/** Default measure without a canvas: per-character estimate from the tables above. */
export const estimateWidth: Measure = (text, size, face = 'body') => {
  const table = TABLES[face]
  return Array.from(text).reduce((sum, ch) => sum + emOf(ch, table) * size, 0)
}

/**
 * The largest size, from maxSize down to minSize, that sets `text` in one line, else in two lines, else cut with an
 * ellipsis at minSize. Lines are split at a space, or inside a word when there is none, and cut by characters.
 */
export function fitText(
  text: string,
  maxWidth: number,
  maxSize: number,
  minSize: number,
  measure: Measure,
  face: MeasureFace = 'body',
): Fit {
  const fits = (s: string, size: number) => measure(s, size, face) <= maxWidth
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
