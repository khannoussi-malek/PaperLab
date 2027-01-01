// What every card style shares: fitting text to its space, placing it, and drawing the photo and the QR code.
import { fitText, type Fit, type Measure, type MeasureFace } from './fitText'

export interface CardData {
  name: string | null
  affiliation: string | null
  field: string | null
  orcid: string | null
  personId: string // seeds the pattern only, never printed
  shortId: string // printed
  photo: string | null // a data: URI
  qrSvg: string | null // a complete <svg> with a viewBox, black on transparent
}

export const W = 1012
export const H = 638
// One container-query unit (1cqw) of the mockup's card, as in the approved look.
export const cq = (n: number) => (n * W) / 100
export const SERIF = "'Crimson Pro Variable', Georgia, serif"
export const SANS = "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif"
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/
const PHOTO_PREFIX = 'data:image/jpeg;base64,'
// The space inside the note is non-breaking, so the note never wraps across two lines.
const NOTE = '(not\u00a0verified)'
const NOTE_SCALE = 0.75 // the note is set at this share of the body size
const ELLIPSIS = '…'
const NAME_TWO_LINE_MIN = cq(4) // a long name may go this small, in two lines, before it is cut

export interface TextStyle {
  font: string
  face: MeasureFace
  fill: string
  weight?: number
  italic?: boolean
  leading: number // line height as a multiple of the font size
}
interface Part {
  style: TextStyle
  text: string
  width: number
  maxLines: number
  rtl?: boolean
}
export interface Fitted {
  part: Part
  fit: Fit
  noteScale?: number // set when the note is shrunk to keep its line whole
}
export interface Box {
  left: number
  width: number
  align: 'start' | 'middle'
}
interface Placed {
  text: string
  size: number
  x: number
  y: number
  anchor: 'start' | 'middle' | 'end'
  style: TextStyle
  rtl: boolean
  noteScale: number
}

export const n = (v: number) => v.toFixed(1)
export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
// Empty fields leave no gap: blank and missing values both become null.
export const clean = (s: string | null): string | null => s?.trim() || null
export const isRtl = (text: string): boolean => {
  const strong = text.match(/\p{L}/u)?.[0]
  return strong !== undefined && RTL_LETTER.test(strong)
}
export const photoOf = (photo: string | null): string | null => (photo?.startsWith(PHOTO_PREFIX) ? photo : null)
export const orcidLine = (card: CardData): string | null => {
  const orcid = clean(card.orcid)
  return orcid ? `ORCID ${orcid} ${NOTE}` : null
}
/** The "Your name" fallback keeps the card readable before the owner has typed anything. */
export const nameOf = (card: CardData): string => clean(card.name) ?? 'Your name'

export function part(style: TextStyle, text: string, width: number, maxLines = 2, rtl = false): Part {
  return { style, text, width, maxLines, rtl }
}

/** "(not verified)" is drawn smaller, so it is measured at its own size. */
const withNote =
  (m: Measure): Measure =>
  (text, size, face) => {
    const at = text.endsWith(NOTE) ? text.length - NOTE.length : -1
    return at < 0 ? m(text, size, face) : m(text.slice(0, at), size, face) + m(NOTE, size * NOTE_SCALE, face)
  }

/** A name in one line down to 60% of its size, else in two lines down to NAME_TWO_LINE_MIN. */
function fitName(text: string, width: number, maxSize: number, m: Measure, face: MeasureFace): Fit {
  const oneOrTwo = fitText(text, width, maxSize, maxSize * 0.6, m, face)
  return isCut(oneOrTwo) ? fitText(text, width, maxSize, NAME_TWO_LINE_MIN, m, face) : oneOrTwo
}

/** The largest note share, down to 0.4, at which the ORCID line (note included) fits its width at `size`. */
function noteScaleFor(text: string, width: number, size: number, m: Measure, face: MeasureFace): number {
  const at = text.length - NOTE.length
  for (const scale of [NOTE_SCALE, 0.65, 0.55, 0.45, 0.4]) {
    if (m(text.slice(0, at), size, face) + m(NOTE, size * scale, face) <= width) return scale
  }
  return 0.4
}

/** The size a line is set in: a note that stands alone is set at the note's share. */
const lineSize = (text: string, size: number) => (text === NOTE ? size * NOTE_SCALE : size)

export function fitName1(p: Part, maxSize: number, m: Measure): Fitted {
  return { part: p, fit: fitName(p.text, p.width, maxSize, withNote(m), p.style.face) }
}

const isCut = (fit: Fit) => fit.lines.some((line) => line.endsWith(ELLIPSIS))

/** The longest prefix that, with an ellipsis, fits on one line. */
function cutOneLine(text: string, width: number, size: number, m: Measure, face: MeasureFace): string {
  const chars = Array.from(text)
  let k = 0
  while (k < chars.length && m(chars.slice(0, k + 1).join('') + ELLIPSIS, size, face) <= width) k++
  return chars.slice(0, k).join('') + ELLIPSIS
}

/**
 * One body size for every part of a card: the largest size, down to minSize, at which each part fits its line limit
 * without a cut and the lines fit the height budget. Below that, every part is cut at minSize.
 */
export function fitBody(parts: Part[], maxSize: number, minSize: number, m: Measure, budget = Infinity): Fitted[] {
  const at = (size: number): Fitted[] => parts.map((p) => ({ part: p, fit: fitText(p.text, p.width, size, size, withNote(m), p.style.face) }))
  for (let size = maxSize; size > minSize; size -= 0.5) {
    const fitted = at(size)
    const height = fitted.reduce((h, f) => h + heightOf(f), 0)
    if (height <= budget && fitted.every(({ part: p, fit }) => fit.lines.length <= p.maxLines && !isCut(fit))) return fitted
  }
  // At the smallest size a one-line part keeps its whole text: an ORCID shrinks its note, never its number.
  return parts.map((p) => {
    if (p.maxLines !== 1) return { part: p, fit: fitText(p.text, p.width, minSize, minSize, withNote(m), p.style.face) }
    if (p.text.endsWith(NOTE) && m(p.text.slice(0, -NOTE.length), minSize, p.style.face) <= p.width) {
      return { part: p, fit: { size: minSize, lines: [p.text] }, noteScale: noteScaleFor(p.text, p.width, minSize, m, p.style.face) }
    }
    return { part: p, fit: { size: minSize, lines: [cutOneLine(p.text, p.width, minSize, m, p.style.face)] } }
  })
}

/** The line boxes of fitted items, one per printed line, in order. */
function linesOf(items: Fitted[]) {
  return items.flatMap((f) => f.fit.lines.map((text) => ({ p: f.part, size: f.fit.size, text, noteScale: f.noteScale ?? NOTE_SCALE })))
}

export const heightOf = ({ part: p, fit }: Fitted) =>
  fit.lines.reduce((h, line) => h + p.style.leading * lineSize(line, fit.size), 0)

/** Baselines for the lines of `items` stacked from `top`; if they would pass `limit`, the gaps shrink evenly. */
export function stack(items: Fitted[], top: number, limit: number): { ys: number[]; bottom: number } {
  const need = items.reduce((h, f) => h + heightOf(f), 0)
  const scale = need > 0 ? Math.max(0, Math.min(1, (limit - top) / need)) : 1
  const ys: number[] = []
  let y = top
  for (const { part: p, fit } of items) {
    for (const line of fit.lines) {
      const size = lineSize(line, fit.size)
      const gap = p.style.leading * size * scale
      ys.push(y + gap / 2 + 0.3 * size) // baseline, centred in its line gap
      y += gap
    }
  }
  return { ys, bottom: y }
}

/**
 * Puts each line at its baseline. Right-to-left text is anchored at its end, which is its left edge in right-to-left
 * text, so it starts at the box's left margin without measuring.
 */
export function place(items: Fitted[], ys: number[], box: Box): Placed[] {
  return linesOf(items).map(({ p, size, text, noteScale }, i) => {
    const rtl = p.rtl === true
    const centred = box.align === 'middle'
    return {
      text,
      size: lineSize(text, size),
      x: centred ? box.left + box.width / 2 : box.left,
      y: ys[i],
      anchor: centred ? 'middle' : rtl ? 'end' : 'start',
      style: p.style,
      rtl,
      noteScale,
    }
  })
}

export function textSvg(p: Placed): string {
  const attrs = [
    `x="${n(p.x)}"`,
    `y="${n(p.y)}"`,
    `font-family="${p.style.font}"`,
    `font-size="${p.size.toFixed(2)}"`,
    `fill="${p.style.fill}"`,
    p.style.weight ? `font-weight="${p.style.weight}"` : '',
    p.style.italic ? 'font-style="italic"' : '',
    p.anchor === 'start' ? '' : `text-anchor="${p.anchor}"`,
    p.rtl ? 'direction="rtl"' : '',
  ]
  const at = p.text.endsWith(NOTE) ? p.text.length - NOTE.length : -1
  const content =
    at < 0 || p.text === NOTE
      ? esc(p.text)
      : `${esc(p.text.slice(0, at))}<tspan font-size="${(p.size * p.noteScale).toFixed(2)}">${NOTE}</tspan>`
  return `<text ${attrs.filter(Boolean).join(' ')}>${content}</text>`
}

/** The QR from our server, nested at (x, y): its opening tag gets the position and keeps its own viewBox. */
export function qrSvg(qr: string | null, x: number, y: number, size: number): string {
  const open = qr?.match(/<svg\b[^>]*>/)?.[0]
  const viewBox = open?.match(/viewBox="([^"]+)"/)?.[1]
  if (!qr || !open || !viewBox) return ''
  const nested = `<svg x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" viewBox="${viewBox}">`
  return qr.replace(/<svg\b[^>]*>/, nested)
}

/** The QR on its box: a fill and optional border, padding inside the box. */
export function qrBox(x: number, y: number, size: number, pad: number, fill: string, stroke: string | null, qr: string | null): string {
  const box = `<rect x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" rx="${n(cq(1.5))}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ''}/>`
  return box + qrSvg(qr, x + pad, y + pad, size - 2 * pad)
}

export function photoSvg(src: string, x: number, y: number, size: number): string {
  return `<image href="${esc(src)}" x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" preserveAspectRatio="xMidYMid slice"/>`
}

/** The card's affiliation, field and ORCID, as body parts of one shared size. */
export function fitBodyFor(card: CardData, style: TextStyle, width: number, maxLines: number, maxSize: number, minSize: number, m: Measure, budget?: number): Fitted[] {
  const texts = [clean(card.affiliation), clean(card.field), orcidLine(card)]
  const parts = texts.filter((t): t is string => t !== null).map((t) => part(style, t, width, maxLines))
  return fitBody(parts, maxSize, minSize, m, budget)
}
