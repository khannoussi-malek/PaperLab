import { estimateWidth, fitText, type Fit, type Measure } from './fitText'
import { patternBars } from './pattern'

export type { Measure } from './fitText'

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
const SERIF = "'Crimson Pro Variable', Georgia, serif"
const SANS = "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif"
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/
const PHOTO_PREFIX = 'data:image/jpeg;base64,'

interface TextStyle {
  font: string
  fill: string
  weight?: number
  italic?: boolean
  leading: number // line height as a multiple of the font size
}
interface Part extends TextStyle {
  text: string
  width: number
  maxSize: number
  minSize: number
  rtl?: boolean
}
type Anchor = 'start' | 'middle'
interface Fitted {
  part: Part
  fit: Fit
}
interface Placed {
  text: string
  size: number
  x: number
  y: number
  anchor: Anchor
  style: TextStyle
  rtl: boolean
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

function part(text: string, style: TextStyle, width: number, maxSize: number, minSize: number, rtl = false): Part {
  return { ...style, text, width, maxSize, minSize, rtl }
}

function fitAll(parts: Part[], measure: Measure): Fitted[] {
  return parts.map((p) => ({ part: p, fit: fitText(p.text, p.width, p.maxSize, p.minSize, measure) }))
}

const heightOf = ({ part: p, fit }: Fitted) => fit.lines.length * fit.size * p.leading

/**
 * Stacks fitted text from `top`, in the box whose left edge is `left` and whose width is each part's width. If it would
 * pass `limit`, every line gap shrinks evenly. Right-to-left text hangs from the box's right edge.
 */
function flow(items: Fitted[], left: number, anchor: Anchor, top: number, limit: number): { texts: Placed[]; bottom: number } {
  const need = items.reduce((h, f) => h + heightOf(f), 0)
  const scale = need > 0 ? Math.max(0, Math.min(1, (limit - top) / need)) : 1
  const texts: Placed[] = []
  let y = top
  for (const { part: p, fit } of items) {
    for (const line of fit.lines) {
      const gap = p.leading * fit.size * scale
      const rtl = p.rtl === true
      const x = rtl ? left + p.width : anchor === 'middle' ? left + p.width / 2 : left
      texts.push({
        text: line,
        size: fit.size,
        x,
        y: y + gap / 2 + 0.3 * fit.size, // baseline: centred in its line gap
        anchor: rtl ? 'start' : anchor, // in right-to-left text, 'start' hangs from x to the left
        style: p,
        rtl,
      })
      y += gap
    }
  }
  return { texts, bottom: y }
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
  return `<text ${attrs.filter(Boolean).join(' ')}>${esc(p.text)}</text>`
}

/** The QR from our server, nested at (x, y): its opening tag gets the position and keeps its own viewBox. */
function qrSvg(qr: string | null, x: number, y: number, size: number): string {
  const open = qr?.match(/<svg\b[^>]*>/)?.[0]
  const viewBox = open?.match(/viewBox="([^"]+)"/)?.[1]
  if (!qr || !open || !viewBox) return ''
  const nested = `<svg x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" viewBox="${viewBox}">`
  return qr.replace(/<svg\b[^>]*>/, nested)
}

function photoSvg(src: string, x: number, y: number, size: number): string {
  return `<image href="${esc(src)}" x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" preserveAspectRatio="xMidYMid slice"/>`
}

/** The "Your name" fallback keeps the card readable before the owner has typed anything. */
const nameOf = (card: CardData): string => clean(card.name) ?? 'Your name'

/** Affiliation, field and ORCID as parts; each is only there when filled in. */
function infoParts(card: CardData, style: TextStyle, width: number, maxSize: number, minSize: number): Part[] {
  const lines = [clean(card.affiliation), clean(card.field), orcidLine(card)]
  return lines.filter((t): t is string => t !== null).map((t) => part(t, style, width, maxSize, minSize))
}

function orcidLine(card: CardData): string | null {
  const orcid = clean(card.orcid)
  return orcid ? `ORCID ${orcid} (not verified)` : null
}

function indexCard(card: CardData, m: Measure): string {
  const photo = photoOf(card.photo)
  const photoX = W - cq(5) - cq(17)
  const left = cq(6)
  const rulesTop = cq(26)
  const ink = '#0f172a'
  const name = nameOf(card)
  const nameStyle = { font: SERIF, fill: ink, weight: 600, leading: 1.05 }
  const nameParts = fitAll([part(name, nameStyle, (photo ? photoX - cq(2) : W - cq(5)) - left, cq(10), cq(5), isRtl(name))], m)
  const nameBlock = flow(nameParts, left, 'start', cq(9.5), rulesTop - cq(1))

  // The highlight is the mockup's yellow band behind each name line.
  const highlights = nameBlock.texts.map((t) => {
    const tw = m(t.text, t.size)
    const start = t.rtl ? t.x - tw : t.anchor === 'middle' ? t.x - tw / 2 : t.x
    return `<rect x="${n(start - cq(1))}" y="${n(t.y - 0.28 * t.size)}" width="${n(tw + cq(2))}" height="${n(0.48 * t.size)}" fill="rgb(250 204 21 / 0.7)"/>`
  })

  const qrSize = cq(21)
  const qrX = W - cq(5) - qrSize
  const qrY = H - cq(4) - qrSize
  const infoWidth = qrX - cq(3) - left
  const infoStyle = { font: SANS, fill: '#1e293b', leading: 1.644 }
  const id = part(card.shortId, { ...infoStyle, weight: 600 }, infoWidth, cq(4.5), cq(2.5))
  const info = flow(fitAll([...infoParts(card, infoStyle, infoWidth, cq(4.5), cq(2.5)), id], m), left, 'start', rulesTop + cq(0.3), H - cq(3))

  const rules = [`<line x1="0" y1="${n(rulesTop)}" x2="${W}" y2="${n(rulesTop)}" stroke="#dc7f78" stroke-width="1.5"/>`]
  for (let k = 1; k <= 4; k++) {
    const y = cq(26 + 7.4 * k) - 1
    rules.push(`<line x1="0" y1="${n(y)}" x2="${W}" y2="${n(y)}" stroke="#c3d5ea" stroke-width="1"/>`)
  }
  return [
    `<rect width="${W}" height="${H}" rx="14" fill="#fbf8f0" stroke="#e7dfcb" stroke-width="2"/>`,
    ...rules,
    photo ? photoSvg(photo, photoX, cq(5), cq(17)) : '',
    ...highlights,
    ...nameBlock.texts.map(textSvg),
    ...info.texts.map(textSvg),
    qrBox(qrX, qrY, qrSize, cq(1.8), '#fff', '#e7dfcb', card.qrSvg),
  ].join('')
}

/** The QR on its white box: a border when given, padding inside the box. */
function qrBox(x: number, y: number, size: number, pad: number, fill: string, stroke: string | null, qr: string | null): string {
  const box = `<rect x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" rx="${n(cq(1.5))}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ''}/>`
  return box + qrSvg(qr, x + pad, y + pad, size - 2 * pad)
}

function readingCard(card: CardData, m: Measure): string {
  const ink = '#f1f5f9'
  const patW = W * 0.38
  const patX = W - patW
  const left = cq(6)
  const photo = photoOf(card.photo)
  const photoSize = cq(11)
  const nameTop = photo ? cq(6) + photoSize + cq(2.5) : cq(6)
  const name = nameOf(card)
  const textWidth = patX - cq(3) - left // up to the pattern, so the ORCID line keeps its whole text
  const nameStyle = { font: SERIF, fill: ink, weight: 600, leading: 1.05 }
  const bodyStyle = { font: SANS, fill: '#cbd5e1', leading: 1.45 }
  const idTop = H - cq(5) - cq(4) // the ID's line sits on the bottom margin
  const idFit = fitText(card.shortId, patX - cq(3) - left, cq(4), cq(2.5), m)
  const items = fitAll(
    [part(name, nameStyle, cq(50), cq(10), cq(5), isRtl(name)), ...infoParts(card, bodyStyle, textWidth, cq(4.2), cq(2.4))],
    m,
  )
  const body = flow(items, left, 'start', nameTop, idTop - cq(2))

  const id: Placed = { text: idFit.lines[0], size: idFit.size, x: left, y: H - cq(5), anchor: 'start', style: { font: SANS, fill: '#facc15', weight: 600, leading: 1 }, rtl: false }
  const qrSize = cq(19)
  const bars = patternBars(card.personId, patW, H, 14).map(
    (b) => `<rect x="${n(b.x + patX)}" y="${n(b.y)}" width="${n(b.width)}" height="${n(b.height)}" rx="${n(b.height / 2)}" fill="${b.color}"/>`,
  )
  return [
    `<rect width="${W}" height="${H}" rx="14" fill="#0f172a"/>`,
    ...bars,
    photo ? photoSvg(photo, left, cq(6), photoSize) : '',
    ...body.texts.map(textSvg),
    textSvg(id),
    qrBox(W - cq(5) - qrSize, H - cq(5) - qrSize, qrSize, cq(1.8), '#fff', null, card.qrSvg),
  ].join('')
}

function firstPage(card: CardData, m: Measure): string {
  const ink = '#0f172a'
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

  const keywords = clean(card.field)
  const orcid = orcidLine(card)
  const absTexts = [...(keywords ? [`Keywords: ${keywords}`] : []), ...(orcid ? [orcid] : [])]
  const absStyle = { font: SERIF, fill: '#1e293b', leading: 1.35 }
  const abs = fitAll(absTexts.map((t) => part(t, absStyle, absWidth, cq(4.3), cq(2.6))), m)
  const absHeight = abs.reduce((h, f) => h + heightOf(f), 0)
  const absTop = absBottom - absHeight
  const absRule = abs.length
    ? `<line x1="${n(absLeft)}" y1="${n(absTop - cq(2.4))}" x2="${n(absLeft + absWidth)}" y2="${n(absTop - cq(2.4))}" stroke="#0f172a" stroke-width="1.5"/>`
    : ''
  const absBlock = flow(abs, absLeft, 'start', absTop, absBottom)

  const name = nameOf(card)
  const affiliation = clean(card.affiliation)
  const mid = flow(
    fitAll(
      [
        part(name, { font: SERIF, fill: ink, weight: 600, leading: 1.05 }, midWidth, cq(9.4), cq(5), isRtl(name)),
        ...(affiliation ? [part(affiliation, { font: SERIF, fill: '#334155', italic: true, leading: 1.3 }, midWidth, cq(5), cq(3))] : []),
      ],
      m,
    ),
    midLeft,
    'middle',
    cq(6.5),
    (absRule ? absTop - cq(2.4) : absBottom) - cq(2),
  )

  const sideFit = fitText(card.shortId, H - cq(12), cq(3.9), cq(2.5), m)
  const sideBaseline = sideX + cq(1.6) + 0.72 * sideFit.size
  const side = `<text x="${n(sideBaseline)}" y="${n(H / 2)}" transform="rotate(-90 ${n(sideBaseline)} ${n(H / 2)})" text-anchor="middle" font-family="${SANS}" font-size="${sideFit.size.toFixed(2)}" fill="#64748b">${esc(sideFit.lines[0])}</text>`

  const qrSize = cq(22)
  return [
    `<rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="14" fill="#fff" stroke="#cbd5e1" stroke-width="1.5"/>`,
    `<line x1="${n(sideX)}" y1="0" x2="${n(sideX)}" y2="${H}" stroke="#e2e8f0" stroke-width="1"/>`,
    side,
    photo ? photoSvg(photo, photoX, cq(5), photoSize) : '',
    ...mid.texts.map(textSvg),
    absRule,
    ...absBlock.texts.map(textSvg),
    qrBox(W - cq(5) - qrSize, H - cq(5.5) - qrSize, qrSize, 0, 'none', null, card.qrSvg),
  ].join('')
}

export function cardSvg(card: CardData, style: CardStyle, measure: Measure = estimateWidth): string {
  const body = style === 'index_card' ? indexCard(card, measure) : style === 'reading_pattern' ? readingCard(card, measure) : firstPage(card, measure)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${body}</svg>`
}
