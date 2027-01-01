import { estimateWidth, fitText, type Fit, type Measure, type MeasureFace } from './fitText'
import { patternBars } from './pattern'

export type { Measure, MeasureFace } from './fitText'

export type CardStyle = 'index_card' | 'reading_pattern' | 'first_page'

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

const W = 1012
const H = 638
// One container-query unit (1cqw) of the mockup's card, as in the approved look.
const cq = (n: number) => (n * W) / 100
const ROW = cq(7.4) // index card: one text line per ruled line
const SERIF = "'Crimson Pro Variable', Georgia, serif"
const SANS = "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif"
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/
const PHOTO_PREFIX = 'data:image/jpeg;base64,'
// The space inside the note is non-breaking, so the note never wraps across two lines.
const NOTE = '(not\u00a0verified)'
const NOTE_SCALE = 0.75 // the note is set at this share of the body size
const ELLIPSIS = '…'
const NAME_TWO_LINE_MIN = cq(4) // a long name may go this small, in two lines, before it is cut

interface TextStyle {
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
interface Fitted {
  part: Part
  fit: Fit
  noteScale?: number // set when the note is shrunk to keep its line whole
}
interface Box {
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

const n = (v: number) => v.toFixed(1)
const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
// Empty fields leave no gap: blank and missing values both become null.
const clean = (s: string | null): string | null => s?.trim() || null
const isRtl = (text: string): boolean => {
  const strong = text.match(/\p{L}/u)?.[0]
  return strong !== undefined && RTL_LETTER.test(strong)
}
const photoOf = (photo: string | null): string | null => (photo?.startsWith(PHOTO_PREFIX) ? photo : null)
const orcidLine = (card: CardData): string | null => {
  const orcid = clean(card.orcid)
  return orcid ? `ORCID ${orcid} ${NOTE}` : null
}
/** The "Your name" fallback keeps the card readable before the owner has typed anything. */
const nameOf = (card: CardData): string => clean(card.name) ?? 'Your name'

function part(style: TextStyle, text: string, width: number, maxLines = 2, rtl = false): Part {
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

function fitName1(p: Part, maxSize: number, m: Measure): Fitted {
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
function fitBody(parts: Part[], maxSize: number, minSize: number, m: Measure, budget = Infinity): Fitted[] {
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

const heightOf = ({ part: p, fit }: Fitted) =>
  fit.lines.reduce((h, line) => h + p.style.leading * lineSize(line, fit.size), 0)

/** Baselines for the lines of `items` stacked from `top`; if they would pass `limit`, the gaps shrink evenly. */
function stack(items: Fitted[], top: number, limit: number): { ys: number[]; bottom: number } {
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
function place(items: Fitted[], ys: number[], box: Box): Placed[] {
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

function textSvg(p: Placed): string {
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
function qrSvg(qr: string | null, x: number, y: number, size: number): string {
  const open = qr?.match(/<svg\b[^>]*>/)?.[0]
  const viewBox = open?.match(/viewBox="([^"]+)"/)?.[1]
  if (!qr || !open || !viewBox) return ''
  const nested = `<svg x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" viewBox="${viewBox}">`
  return qr.replace(/<svg\b[^>]*>/, nested)
}

/** The QR on its box: a fill and optional border, padding inside the box. */
function qrBox(x: number, y: number, size: number, pad: number, fill: string, stroke: string | null, qr: string | null): string {
  const box = `<rect x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" rx="${n(cq(1.5))}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ''}/>`
  return box + qrSvg(qr, x + pad, y + pad, size - 2 * pad)
}

function photoSvg(src: string, x: number, y: number, size: number): string {
  return `<image href="${esc(src)}" x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" preserveAspectRatio="xMidYMid slice"/>`
}

function indexCard(card: CardData, m: Measure): string {
  const photo = photoOf(card.photo)
  const photoX = W - cq(5) - cq(17)
  const left = cq(6)
  const rulesTop = cq(26)
  const ink = { font: SERIF, face: 'heading' as const, fill: '#0f172a', weight: 600, leading: 1.05 }
  const name = nameOf(card)
  const nameWidth = (photo ? photoX - cq(2) : W - cq(5)) - left
  const nameFit = [fitName1(part(ink, name, nameWidth, 2, isRtl(name)), cq(10), m)]
  const nameStack = stack(nameFit, cq(9.5), rulesTop - cq(1))
  const nameLines = place(nameFit, nameStack.ys, { left, width: nameWidth, align: 'start' })
  // The yellow band covers each name line and 1cqw past each side of it.
  const highlights = nameLines.map((t) => {
    const tw = m(t.text, t.size, t.style.face)
    const start = t.anchor === 'middle' ? t.x - tw / 2 : t.x
    return `<rect x="${n(start - cq(1))}" y="${n(t.y - 0.28 * t.size)}" width="${n(tw + cq(2))}" height="${n(0.48 * t.size)}" fill="rgb(250 204 21 / 0.7)"/>`
  })

  // Affiliation, field, ORCID and the ID, one per ruled line, with no gap for an empty field.
  const qrSize = cq(21)
  const qrX = W - cq(5) - qrSize
  const qrY = H - cq(4) - qrSize
  const infoWidth = qrX - cq(3) - left
  const infoStyle: TextStyle = { font: SANS, face: 'body', fill: '#1e293b', leading: 1.644 }
  const info = fitBodyFor(card, infoStyle, infoWidth, 1, cq(4.5), cq(3), m)
  const idItem: Fitted = {
    part: part({ ...infoStyle, face: 'body-bold', weight: 600 }, card.shortId, infoWidth, 1),
    fit: fitText(card.shortId, infoWidth, cq(4.5), cq(2.5), m, 'body-bold'),
  }
  const rows = [...info, idItem]
  const rowYs = rows.flatMap((f) => f.fit.lines).map((_, i) => rulesTop + ROW * (i + 1) - cq(1.5))
  const rules = [`<line x1="0" y1="${n(rulesTop)}" x2="${W}" y2="${n(rulesTop)}" stroke="#dc7f78" stroke-width="1.5"/>`]
  for (let k = 1; k <= 4; k++) {
    const y = rulesTop + ROW * k - 1
    rules.push(`<line x1="0" y1="${n(y)}" x2="${W}" y2="${n(y)}" stroke="#c3d5ea" stroke-width="1"/>`)
  }
  return [
    `<rect width="${W}" height="${H}" rx="14" fill="#fbf8f0" stroke="#e7dfcb" stroke-width="2"/>`,
    ...rules,
    photo ? photoSvg(photo, photoX, cq(5), cq(17)) : '',
    ...highlights,
    ...nameLines.map(textSvg),
    ...place(rows, rowYs, { left, width: infoWidth, align: 'start' }).map(textSvg),
    qrBox(qrX, qrY, qrSize, cq(1.8), '#fff', '#e7dfcb', card.qrSvg),
  ].join('')
}

/** The card's affiliation, field and ORCID, as body parts of one shared size. */
function fitBodyFor(card: CardData, style: TextStyle, width: number, maxLines: number, maxSize: number, minSize: number, m: Measure, budget?: number): Fitted[] {
  const texts = [clean(card.affiliation), clean(card.field), orcidLine(card)]
  const parts = texts.filter((t): t is string => t !== null).map((t) => part(style, t, width, maxLines))
  return fitBody(parts, maxSize, minSize, m, budget)
}

function readingCard(card: CardData, m: Measure): string {
  const patW = W * 0.38
  const patX = W - patW
  const left = cq(6)
  const photo = photoOf(card.photo)
  const photoSize = cq(11)
  const nameTop = photo ? cq(6) + photoSize + cq(2.5) : cq(6)
  const idTop = H - cq(5) - cq(4) // the ID's line sits on the bottom margin
  const textWidth = patX - cq(3) - left // up to the pattern, so the ORCID line keeps its whole text
  const name = nameOf(card)
  const nameStyle: TextStyle = { font: SERIF, face: 'heading', fill: '#f1f5f9', weight: 600, leading: 1.05 }
  const nameFit = [fitName1(part(nameStyle, name, textWidth, 2, isRtl(name)), cq(10), m)]
  const nameStack = stack(nameFit, nameTop, idTop - cq(2))
  const bodyStyle: TextStyle = { font: SANS, face: 'body', fill: '#cbd5e1', leading: 1.45 }
  const bodyTop = nameStack.bottom + cq(2)
  const bodyFit = fitBodyFor(card, bodyStyle, textWidth, 2, cq(4.2), cq(2.4), m, idTop - cq(2) - bodyTop)
  const bodyStack = stack(bodyFit, bodyTop, idTop - cq(2))
  const idStyle: TextStyle = { font: SANS, face: 'body-bold', fill: '#facc15', weight: 600, leading: 1 }
  const idFit = [{ part: part(idStyle, card.shortId, textWidth, 1), fit: fitText(card.shortId, textWidth, cq(4), cq(2.5), m, 'body-bold') }]
  const idLine = place(idFit, [H - cq(5)], { left, width: textWidth, align: 'start' })

  const qrSize = cq(19)
  const bars = patternBars(card.personId, patW, H, 14).map(
    (b) => `<rect x="${n(b.x + patX)}" y="${n(b.y)}" width="${n(b.width)}" height="${n(b.height)}" rx="${n(b.height / 2)}" fill="${b.color}"/>`,
  )
  return [
    `<rect width="${W}" height="${H}" rx="14" fill="#0f172a"/>`,
    ...bars,
    photo ? photoSvg(photo, left, cq(6), photoSize) : '',
    ...place(nameFit, nameStack.ys, { left, width: textWidth, align: 'start' }).map(textSvg),
    ...place(bodyFit, bodyStack.ys, { left, width: textWidth, align: 'start' }).map(textSvg),
    ...idLine.map(textSvg),
    qrBox(W - cq(5) - qrSize, H - cq(5) - qrSize, qrSize, cq(1.8), '#fff', null, card.qrSvg),
  ].join('')
}

function firstPage(card: CardData, m: Measure): string {
  const sideX = cq(2.6)
  const midLeft = cq(12)
  const photo = photoOf(card.photo)
  const photoSize = cq(14)
  const photoX = W - cq(5) - photoSize
  const midRight = photo ? photoX - cq(2) : W - cq(5)
  const midWidth = midRight - midLeft
  const absLeft = cq(13)
  const absWidth = W - cq(31) - absLeft
  const absBottom = H - cq(6.5)

  // The affiliation (in the middle) and the keywords and ORCID (at the foot) share one body size.
  const affiliation = clean(card.affiliation)
  const keywords = clean(card.field)
  const orcid = orcidLine(card)
  const affStyle: TextStyle = { font: SERIF, face: 'heading-italic', fill: '#334155', italic: true, leading: 1.3 }
  const absStyle: TextStyle = { font: SERIF, face: 'heading', fill: '#1e293b', leading: 1.35 }
  const bodyParts = [
    ...(affiliation ? [part(affStyle, affiliation, midWidth)] : []),
    ...(keywords ? [part(absStyle, `Keywords: ${keywords}`, absWidth)] : []),
    ...(orcid ? [part(absStyle, orcid, absWidth)] : []),
  ]
  const fitted = fitBody(bodyParts, cq(4.6), cq(3), m)
  const abs = fitted.filter((f) => !f.part.style.italic)
  const aff = fitted.filter((f) => f.part.style.italic)
  const absHeight = abs.reduce((h, f) => h + heightOf(f), 0)
  const absTop = absBottom - absHeight
  const absStack = stack(abs, absTop, absBottom)
  const absRule = abs.length
    ? `<line x1="${n(absLeft)}" y1="${n(absTop - cq(2.4))}" x2="${n(absLeft + absWidth)}" y2="${n(absTop - cq(2.4))}" stroke="#0f172a" stroke-width="1.5"/>`
    : ''
  // The middle column stops above the QR code's top edge, which is as wide as the column.
  const qrSize = cq(22)
  const qrTop = H - cq(5.5) - qrSize
  const midLimit = Math.min(abs.length ? absTop - cq(2.4) : absBottom, qrTop) - cq(2)

  // The name, then a gap, then the affiliation, centred in the middle column.
  const name = nameOf(card)
  const nameFit = [fitName1(part({ font: SERIF, face: 'heading', fill: '#0f172a', weight: 600, leading: 1.05 }, name, midWidth, 2, isRtl(name)), cq(9.4), m)]
  const nameStack = stack(nameFit, cq(6.5), midLimit)
  const mid: Box = { left: midLeft, width: midWidth, align: 'middle' }
  const affStack = stack(aff, nameStack.bottom + cq(2), midLimit)

  const sideFit = fitText(card.shortId, H - cq(12), cq(3.9), cq(2.5), m)
  const sideBaseline = sideX + cq(1.6) + 0.72 * sideFit.size
  const side = `<text x="${n(sideBaseline)}" y="${n(H / 2)}" transform="rotate(-90 ${n(sideBaseline)} ${n(H / 2)})" text-anchor="middle" font-family="${SANS}" font-size="${sideFit.size.toFixed(2)}" fill="#64748b">${esc(sideFit.lines[0])}</text>`

  return [
    `<rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="14" fill="#fff" stroke="#cbd5e1" stroke-width="1.5"/>`,
    `<line x1="${n(sideX)}" y1="0" x2="${n(sideX)}" y2="${H}" stroke="#e2e8f0" stroke-width="1"/>`,
    side,
    photo ? photoSvg(photo, photoX, cq(5), photoSize) : '',
    ...place(nameFit, nameStack.ys, mid).map(textSvg),
    ...place(aff, affStack.ys, mid).map(textSvg),
    absRule,
    ...place(abs, absStack.ys, { left: absLeft, width: absWidth, align: 'start' }).map(textSvg),
    qrBox(W - cq(5) - qrSize, H - cq(5.5) - qrSize, qrSize, 0, 'none', null, card.qrSvg),
  ].join('')
}

export function cardSvg(card: CardData, style: CardStyle, measure: Measure = estimateWidth): string {
  const body = style === 'index_card' ? indexCard(card, measure) : style === 'reading_pattern' ? readingCard(card, measure) : firstPage(card, measure)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${body}</svg>`
}
