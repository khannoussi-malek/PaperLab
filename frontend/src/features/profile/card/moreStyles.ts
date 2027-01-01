import {
  cq,
  fitBodyFor,
  fitName1,
  H,
  isRtl,
  n,
  nameOf,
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
  type CardData,
  type Fitted,
  type TextStyle,
} from './cardText'
import { fitText, type Measure } from './fitText'
import { seededRandom } from './pattern'

const LEFT = cq(6)

const line = (x1: number, y1: number, x2: number, y2: number, stroke: string, width: number) =>
  `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${stroke}" stroke-width="${width}"/>`

const nameStyle = (fill: string): TextStyle => ({ font: SERIF, face: 'heading', fill, weight: 600, leading: 1.05 })

function fittedName(card: CardData, fill: string, width: number, maxSize: number, m: Measure): Fitted[] {
  const name = nameOf(card)
  return [fitName1(part(nameStyle(fill), name, width, 2, isRtl(name)), maxSize, m)]
}

function fittedId(card: CardData, fill: string, width: number, m: Measure): Fitted {
  const style: TextStyle = { font: SANS, face: 'body-bold', fill, weight: 600, leading: 1 }
  return { part: part(style, card.shortId, width, 1), fit: fitText(card.shortId, width, cq(4), cq(2.5), m, 'body-bold') }
}

/** A technical drawing: grid paper, the name with its dimension line, and the details in a title block. */
export function blueprint(card: CardData, m: Measure): string {
  const pale = '#a9c8ee'
  const grid = Array.from({ length: 24 }, (_, i) => (i + 1) * cq(4)).flatMap((at) => [
    line(at, 0, at, H, 'rgb(255 255 255 / 0.08)', 1),
    at < H ? line(0, at, W, at, 'rgb(255 255 255 / 0.08)', 1) : '',
  ])
  const photo = photoOf(card.photo)
  const photoSize = cq(17)
  const photoX = W - cq(5) - photoSize
  const nameWidth = (photo ? photoX - cq(2) : W - cq(5)) - LEFT
  const name = fittedName(card, '#ffffff', nameWidth, cq(10), m)
  const nameStack = stack(name, cq(6), cq(27))
  const nameLines = place(name, nameStack.ys, { left: LEFT, width: nameWidth, align: 'start' })
  // The dimension line is as long as the widest name line, the way a drawing gives a part's length.
  const measured = Math.max(...nameLines.map((t) => m(t.text, t.size, t.style.face)))
  const dimY = nameStack.bottom + cq(1.8)
  const ticks = [LEFT, LEFT + measured].map((x) => line(x, dimY - cq(0.9), x, dimY + cq(0.9), pale, 2))

  const qrSize = cq(21)
  const qrX = W - cq(5) - qrSize
  const qrY = H - cq(5) - qrSize
  const boxWidth = qrX - cq(3) - LEFT
  const textWidth = boxWidth - cq(3)
  const row = cq(6.4)
  const body = fitBodyFor(card, { font: SANS, face: 'body', fill: '#e6f0fc', leading: 1.5 }, textWidth, 1, cq(4), cq(2.6), m)
  const rows = [...body, fittedId(card, '#ffffff', textWidth, m)]
  const count = rows.flatMap((f) => f.fit.lines).length
  const boxTop = H - cq(5) - row * count
  const baselines = Array.from({ length: count }, (_, i) => boxTop + row * (i + 0.5) + cq(1.3))
  return [
    `<rect width="${W}" height="${H}" rx="14" fill="#1d4a84"/>`,
    ...grid,
    photo ? photoSvg(photo, photoX, cq(5), photoSize) + `<rect x="${n(photoX)}" y="${n(cq(5))}" width="${n(photoSize)}" height="${n(photoSize)}" fill="none" stroke="${pale}" stroke-width="2"/>` : '',
    ...nameLines.map(textSvg),
    line(LEFT, dimY, LEFT + measured, dimY, pale, 2),
    ...ticks,
    `<rect x="${n(LEFT)}" y="${n(boxTop)}" width="${n(boxWidth)}" height="${n(row * count)}" fill="#1d4a84" stroke="${pale}" stroke-width="2"/>`,
    ...Array.from({ length: count - 1 }, (_, i) => line(LEFT, boxTop + row * (i + 1), LEFT + boxWidth, boxTop + row * (i + 1), pale, 1)),
    ...place(rows, baselines, { left: LEFT + cq(1.5), width: textWidth, align: 'start' }).map(textSvg),
    qrBox(qrX, qrY, qrSize, cq(1.8), '#fff', null, card.qrSvg),
  ].join('')
}

/** A cloth-bound book: dark green with a spine, a gold double frame and centred gold lettering. */
export function bookCover(card: CardData, m: Measure): string {
  const gold = '#e9cd7e'
  const spine = cq(5)
  const frame = (inset: number, width: number) =>
    `<rect x="${n(spine + inset)}" y="${n(inset)}" width="${n(W - spine - 2 * inset)}" height="${n(H - 2 * inset)}" rx="6" fill="none" stroke="${gold}" stroke-width="${width}"/>`
  const sideSize = cq(18)
  const sideX = W - cq(5.5) - sideSize
  const box = { left: spine + cq(5), width: sideX - cq(3) - spine - cq(5), align: 'middle' as const }
  const middle = box.left + box.width / 2
  const photo = photoOf(card.photo)

  const name = fittedName(card, gold, box.width, cq(8.5), m)
  const nameStack = stack(name, cq(8), cq(26))
  const ornamentY = nameStack.bottom + cq(3)
  const idY = H - cq(7.5)
  const bodyTop = ornamentY + cq(2.5)
  const bodyLimit = idY - cq(5)
  const style: TextStyle = { font: SERIF, face: 'heading', fill: '#f3ead0', leading: 1.4 }
  const body = fitBodyFor(card, style, box.width, 2, cq(4.4), cq(2.6), m, bodyLimit - bodyTop)
  return [
    `<rect width="${W}" height="${H}" rx="14" fill="#173f31"/>`,
    `<path d="M14 0H${n(spine)}V${H}H14A14 14 0 0 1 0 ${H - 14}V14A14 14 0 0 1 14 0Z" fill="#0f2c22"/>`,
    frame(cq(2), 3),
    frame(cq(3), 1),
    ...place(name, nameStack.ys, box).map(textSvg),
    line(middle - cq(12), ornamentY, middle - cq(2), ornamentY, gold, 1.5),
    line(middle + cq(2), ornamentY, middle + cq(12), ornamentY, gold, 1.5),
    `<path d="M${n(middle)} ${n(ornamentY - cq(1))}l${n(cq(1))} ${n(cq(1))}l${n(-cq(1))} ${n(cq(1))}l${n(-cq(1))} ${n(-cq(1))}Z" fill="${gold}"/>`,
    ...place(body, stack(body, bodyTop, bodyLimit).ys, box).map(textSvg),
    ...place([fittedId(card, gold, box.width, m)], [idY], box).map(textSvg),
    photo ? photoSvg(photo, sideX, cq(5.5), sideSize) : '',
    qrBox(sideX, H - cq(5.5) - sideSize, sideSize, cq(1.5), '#fff', null, card.qrSvg),
  ].join('')
}

interface Dot {
  x: number
  y: number
  r: number
  color: string
}

const DOT_COLORS = ['#7c3aed', '#2563eb', '#059669', '#d97706']

/** Dots that keep their distance from each other and from the QR code; the same person always gets the same ones. */
function graphDots(personId: string, left: number, hub: Dot, qrSize: number): Dot[] {
  const rnd = seededRandom(personId)
  const tries = Array.from({ length: 160 }, (): Dot => {
    const r = cq(0.9 + rnd() * 1.3)
    const x = left + r + rnd() * (W - left - 2 * r)
    return { x, y: r + rnd() * (H - 2 * r), r, color: DOT_COLORS[Math.floor(rnd() * DOT_COLORS.length)] }
  })
  const offQr = tries.filter((d) => {
    const edge = d.r + cq(1)
    const beside = d.x + edge < W - cq(5) - qrSize || d.x - edge > W - cq(5)
    return beside || d.y + edge < H - cq(5) - qrSize || d.y - edge > H - cq(5)
  })
  return offQr.reduce<Dot[]>(
    (kept, dot) => (kept.length < 20 && kept.every((k) => Math.hypot(k.x - dot.x, k.y - dot.y) > k.r + dot.r + cq(3.5)) ? [...kept, dot] : kept),
    [hub],
  )
}

/** A paper network: every dot is linked to the two nearest ones before it, as a paper cites earlier papers. */
export function citationGraph(card: CardData, m: Measure): string {
  const graphLeft = W * 0.64
  const textWidth = W * 0.62 - cq(3) - LEFT
  const photo = photoOf(card.photo)
  const photoSize = cq(17)
  const hub: Dot = { x: W - cq(18), y: cq(15), r: photo ? photoSize / 2 + cq(0.6) : cq(3.4), color: '#7c3aed' }
  const qrSize = cq(19)
  const dots = graphDots(card.personId, graphLeft, hub, qrSize)
  const links = dots.flatMap((dot, i) =>
    [...dots.slice(0, i)]
      .sort((a, b) => Math.hypot(a.x - dot.x, a.y - dot.y) - Math.hypot(b.x - dot.x, b.y - dot.y))
      .slice(0, 2)
      .map((to) => line(dot.x, dot.y, to.x, to.y, '#c4b5fd', 2)),
  )
  const idY = H - cq(6)
  const name = fittedName(card, '#1e1b4b', textWidth, cq(10), m)
  const nameStack = stack(name, cq(6), cq(28))
  const bodyTop = nameStack.bottom + cq(2)
  const bodyLimit = idY - cq(6)
  const body = fitBodyFor(card, { font: SANS, face: 'body', fill: '#3b3a5a', leading: 1.45 }, textWidth, 2, cq(4.2), cq(2.4), m, bodyLimit - bodyTop)
  const column = { left: LEFT, width: textWidth, align: 'start' as const }
  const photoClip = 'paperlab-card-photo'
  return [
    `<rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="14" fill="#faf9ff" stroke="#ddd6fe" stroke-width="1.5"/>`,
    ...links,
    ...dots.map((d) => `<circle cx="${n(d.x)}" cy="${n(d.y)}" r="${n(d.r)}" fill="${d.color}"/>`),
    photo
      ? `<clipPath id="${photoClip}"><path d="M${n(hub.x - photoSize / 2)} ${n(hub.y)}a${n(photoSize / 2)} ${n(photoSize / 2)} 0 1 0 ${n(photoSize)} 0a${n(photoSize / 2)} ${n(photoSize / 2)} 0 1 0 ${n(-photoSize)} 0Z"/></clipPath>` +
        `<g clip-path="url(#${photoClip})">${photoSvg(photo, hub.x - photoSize / 2, hub.y - photoSize / 2, photoSize)}</g>`
      : '',
    ...place(name, nameStack.ys, column).map(textSvg),
    ...place(body, stack(body, bodyTop, bodyLimit).ys, column).map(textSvg),
    ...place([fittedId(card, '#6d28d9', textWidth, m)], [idY], column).map(textSvg),
    qrBox(W - cq(5) - qrSize, H - cq(5) - qrSize, qrSize, cq(1.8), '#fff', '#ddd6fe', card.qrSvg),
  ].join('')
}
