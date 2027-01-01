import { estimateWidth, fitText, type Measure } from './fitText'
import {
  clean,
  cq,
  esc,
  fitBody,
  fitBodyFor,
  fitName1,
  H,
  heightOf,
  isRtl,
  n,
  nameOf,
  orcidLine,
  part,
  photoOf,
  photoSvg,
  place,
  qrBox,
  SANS,
  SERIF,
  stack,
  textSvg,
  W,
  type Box,
  type CardData,
  type Fitted,
  type TextStyle,
} from './cardText'
import { blueprint, bookCover, citationGraph } from './moreStyles'
import { patternBars } from './pattern'

export type { CardData } from './cardText'
export type { Measure, MeasureFace } from './fitText'

const ROW = cq(7.4) // index card: one text line per ruled line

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

const DRAW = {
  index_card: indexCard,
  reading_pattern: readingCard,
  first_page: firstPage,
  blueprint,
  book_cover: bookCover,
  citation_graph: citationGraph,
}
export type CardStyle = keyof typeof DRAW

export function cardSvg(card: CardData, style: CardStyle, measure: Measure = estimateWidth): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${DRAW[style](card, measure)}</svg>`
}
