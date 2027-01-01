// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { cardSvg, type CardData, type CardStyle, type Measure } from './cardSvg'
import { estimateWidth, type MeasureFace } from './fitText'

const STYLES: CardStyle[] = ['index_card', 'reading_pattern', 'first_page', 'blueprint', 'book_cover', 'citation_graph']
const CENTRED: CardStyle[] = ['first_page', 'book_cover'] // these centre the name
const QR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"><rect width="29" height="29" fill="#000"/></svg>'
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
const SHORT_ID = 'PL-VCDX-2DWC-V5VD-ZADI'
const FULL_ID = `${SHORT_ID}-ABCD-EFGH`
const W = 1012
const H = 638
const cq = (n: number) => (n * W) / 100

const card = (over: Partial<CardData> = {}): CardData => ({
  name: 'Malek Khannoussi',
  affiliation: 'Independent Researcher',
  field: 'Software engineering, creativity',
  orcid: '0009-0002-3023-0352',
  personId: FULL_ID,
  shortId: SHORT_ID,
  photo: null,
  qrSvg: QR,
  ...over,
})

const parse = (svg: string): Document => {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error(`invalid XML: ${svg.slice(0, 120)}`)
  return doc
}
const textsOf = (svg: string) =>
  [...parse(svg).getElementsByTagName('text')].map((t) => ({
    text: (t.textContent ?? '').replace(/\u00a0/g, ' '), // the note's space is non-breaking in the SVG
    x: Number(t.getAttribute('x')),
    y: Number(t.getAttribute('y')),
    size: Number(t.getAttribute('font-size')),
    anchor: t.getAttribute('text-anchor') ?? 'start',
    rotated: t.hasAttribute('transform'),
    rtl: t.getAttribute('direction') === 'rtl',
    face: faceOf(t),
    weight: Number(t.getAttribute('font-weight') ?? 400),
  }))

/** The measuring face a text is drawn in, from its font attributes. */
function faceOf(t: Element): MeasureFace {
  const serif = (t.getAttribute('font-family') ?? '').includes('Crimson')
  if (serif) return t.getAttribute('font-style') === 'italic' ? 'heading-italic' : 'heading'
  return (t.getAttribute('font-weight') ?? '') === '600' ? 'body-bold' : 'body'
}

/** The box each text takes, from its anchor and the default measure. */
function boxOf(t: ReturnType<typeof textsOf>[number]) {
  const w = estimateWidth(t.text, t.size, t.face)
  // Right-to-left text ends at x, which is its left edge; the centred text is centred on x.
  const left = t.anchor === 'middle' ? t.x - w / 2 : t.x
  return { left, right: left + w, top: t.y - 0.7 * t.size, bottom: t.y + 0.25 * t.size }
}

/** Nested QR codes and photos, each as a box; `pad` keeps text off their edges. */
function obstaclesOf(svg: string, pad = cq(1.5)) {
  const doc = parse(svg)
  const boxes = [...doc.querySelectorAll('svg svg'), ...doc.getElementsByTagName('image')].map((el) => {
    const x = Number(el.getAttribute('x'))
    const y = Number(el.getAttribute('y'))
    const w = Number(el.getAttribute('width'))
    const h = Number(el.getAttribute('height'))
    return { left: x - pad, right: x + w + pad, top: y - pad, bottom: y + h + pad }
  })
  return boxes
}
const overlaps = (a: { left: number; right: number; top: number; bottom: number }, b: typeof a) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

describe('cardSvg', () => {
  it.each(STYLES)('%s is valid XML with the name, short ID and QR', (style) => {
    const svg = cardSvg(card(), style)
    const text = textsOf(svg).map((t) => t.text).join(' ')
    expect(text).toContain('Malek Khannoussi') // the reading pattern sets it on two lines
    expect(text).toContain(SHORT_ID)
    expect(parse(svg).querySelectorAll('svg svg').length).toBe(1)
    expect(svg).toContain(`viewBox="0 0 ${W} ${H}"`)
  })

  it.each(STYLES)('%s never prints the full ID', (style) => {
    expect(cardSvg(card(), style)).not.toContain(FULL_ID)
  })

  it.each(STYLES)('%s escapes user text', (style) => {
    const svg = cardSvg(card({ name: '<b>&"x"' }), style)
    const doc = parse(svg)
    expect(doc.getElementsByTagName('b').length).toBe(0)
    expect(textsOf(svg).map((t) => t.text)).toContain('<b>&"x"')
  })

  it.each(STYLES)('%s leaves no gap or placeholder for empty fields', (style) => {
    const svg = cardSvg(card({ name: null, affiliation: null, field: null, orcid: null }), style)
    expect(svg).not.toMatch(/null|undefined/)
    expect(textsOf(svg).map((t) => t.text)).toContain('Your name')
    expect(textsOf(svg).some((t) => t.text.trim() === '')).toBe(false)
    expect(svg).not.toContain('ORCID')
  })

  it.each(STYLES)('%s prints ORCID as not verified and never mentions email', (style) => {
    const svg = cardSvg(card(), style)
    expect(textsOf(svg).map((t) => t.text).join(' ')).toContain('ORCID 0009-0002-3023-0352 (not verified)')
    expect(svg.toLowerCase()).not.toContain('email')
  })

  it.each(STYLES)('%s prints only the short ID, with no date', (style) => {
    const svg = cardSvg(card(), style)
    expect(svg).not.toMatch(/2027|Jan/)
  })

  it('uses direction rtl only for a name whose first strong letter is right-to-left', () => {
    const arabic = textsOf(cardSvg(card({ name: 'مالك خنوسي' }), 'first_page')).find((t) => t.rtl)
    expect(arabic?.text).toBe('مالك خنوسي')
    expect(textsOf(cardSvg(card(), 'first_page')).some((t) => t.rtl)).toBe(false)
  })

  it.each(STYLES)('%s draws a photo only when it is a JPEG data URI', (style) => {
    expect(parse(cardSvg(card({ photo: JPEG }), style)).getElementsByTagName('image').length).toBe(1)
    expect(parse(cardSvg(card({ photo: 'data:image/png;base64,AAAA' }), style)).getElementsByTagName('image').length).toBe(0)
    expect(parse(cardSvg(card({ photo: 'https://example.com/me.jpg' }), style)).getElementsByTagName('image').length).toBe(0)
  })

  it('puts the name below the photo on the reading pattern', () => {
    const named = (photo: string | null) => textsOf(cardSvg(card({ photo }), 'reading_pattern')).find((t) => t.text.startsWith('Malek'))
    expect(named(JPEG)!.y).toBeGreaterThan(named(null)!.y)
  })
})

const NAMES = [
  'Li',
  'Malek Khannoussi',
  'Wolfeschlegelsteinhausenbergerdorff',
  'María José de la Santísima Trinidad Fernández-Villaverde',
  'مالك خنوسي',
  'Ab'.repeat(60),
]
const LONG_AFFILIATION = 'Institute of Computational Research and Applied Sciences, Department of Information Engineering '.slice(0, 160)
const LONG_FIELD = 'Software engineering, human–computer interaction, creativity support, reading tools '.slice(0, 120)

describe('names and long fields that must fit', () => {
  it.each(STYLES)('%s keeps every name, affiliation and field inside the free area', (style) => {
    for (const name of NAMES) {
      for (const photo of [null, JPEG]) {
        const svg = cardSvg(card({ name, affiliation: LONG_AFFILIATION, field: LONG_FIELD, photo }), style)
        const obstacles = obstaclesOf(svg)
        for (const t of textsOf(svg)) {
          if (t.rotated) continue // the first page's side ID runs up the margin, checked below
          const box = boxOf(t)
          expect(box.left, `${style} ${t.text}`).toBeGreaterThanOrEqual(0)
          expect(box.right, `${style} ${t.text}`).toBeLessThanOrEqual(W)
          expect(box.bottom, `${style} ${t.text}`).toBeLessThanOrEqual(H)
          for (const o of obstacles) expect(overlaps(box, o), `${style} ${t.text} touches a QR or photo`).toBe(false)
        }
      }
    }
  })

  it.each(STYLES)('%s keeps the short ID off the QR code', (style) => {
    const svg = cardSvg(card(), style)
    const id = textsOf(svg).find((t) => t.text === SHORT_ID)!
    const box = boxOf(id)
    for (const o of obstaclesOf(svg)) expect(overlaps(box, o)).toBe(false)
  })

  it('keeps the reading pattern clear of every text', () => {
    const svg = cardSvg(card(), 'reading_pattern')
    const patternLeft = W - W * 0.38
    for (const t of textsOf(svg)) expect(boxOf(t).right, t.text).toBeLessThanOrEqual(patternLeft)
  })

  it('keeps the first page side ID up the left margin, clear of the text', () => {
    const svg = cardSvg(card(), 'first_page')
    const side = textsOf(svg).find((t) => t.rotated)!
    expect(side.text).toBe(SHORT_ID)
    expect(side.x).toBeLessThan(cq(12))
    expect(side.y).toBeGreaterThan(0)
    for (const t of textsOf(svg).filter((x) => !x.rotated)) expect(boxOf(t).left).toBeGreaterThanOrEqual(cq(12) - 0.5) // SVG coordinates round to 0.1
  })
})

describe('name and body sizes', () => {
  it.each(['index_card', 'first_page', 'blueprint'] as CardStyle[])('%s sets "Malek Khannoussi" on one line without a photo', (style) => {
    const lines = textsOf(cardSvg(card(), style)).filter((t) => t.text.startsWith('Malek') || t.text.startsWith('Khannoussi'))
    expect(lines.map((t) => t.text)).toEqual(['Malek Khannoussi'])
  })

  it.each(STYLES)('%s uses one body size for affiliation, field and ORCID', (style) => {
    const body = textsOf(cardSvg(card({ affiliation: 'Independent Researcher', field: 'Software engineering', orcid: '0009-0002-3023-0352' }), style))
      .filter((t) => /^(Independent|Software|Keywords: Software|ORCID)/.test(t.text))
    expect(body.length).toBeGreaterThanOrEqual(3)
    expect(new Set(body.map((t) => t.size)).size).toBe(1)
  })
})

describe('index card baselines sit on the ruled lines', () => {
  // The ruled lines are drawn in the SVG itself; each text line's baseline must sit just above one of them.
  const ruleYs = (svg: string) =>
    [...parse(svg).getElementsByTagName('line')].filter((l) => l.getAttribute('stroke') === '#c3d5ea').map((l) => Number(l.getAttribute('y1')))
  // Coordinates are written to 0.1, so the left margin is matched with that tolerance.
  const bodyLines = (svg: string) => textsOf(svg).filter((t) => Math.abs(t.x - cq(6)) < 0.1 && t.y > cq(26) && !t.rotated)

  it('puts each body line one rule above its baseline, one line per rule', () => {
    const svg = cardSvg(card(), 'index_card')
    const rules = ruleYs(svg)
    const lines = bodyLines(svg)
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.length).toBeLessThanOrEqual(rules.length)
    for (const t of lines) {
      const rule = rules.find((r) => r - t.y > cq(1.5) - 2 && r - t.y < cq(1.5) + 2)
      expect(rule, `${t.text} at y=${t.y} sits on no rule`).toBeDefined()
    }
    expect(new Set(lines.map((t) => t.y)).size).toBe(lines.length)
  })

  it('leaves no gap when the affiliation is empty', () => {
    const svg = cardSvg(card({ affiliation: null }), 'index_card')
    const first = bodyLines(svg)[0]
    expect(first.text).toBe('Software engineering, creativity')
    expect(first.y).toBeCloseTo(ruleYs(svg)[0] - cq(1.5) + 1, 0) // the rule itself is drawn 1 unit above its grid line
  })
})

describe('long names, ORCID and right-to-left placement', () => {
  const MARIA = 'María José de la Santísima Trinidad Fernández-Villaverde'

  // The default estimate runs about 16% wide for Crimson, too wide to prove this name fits. This measure is the real
  // Crimson 600 average (0.43 em a character, measured on the sample text); the browser check uses canvas itself.
  const REAL_HEADING: Measure = (text, size) => Array.from(text).length * 0.43 * size

  it.each(STYLES)('%s sets the long name whole, with and without a photo', (style) => {
    for (const photo of [null, JPEG]) {
      const svg = cardSvg(card({ name: MARIA, photo }), style, REAL_HEADING)
      const names = textsOf(svg).filter((t) => t.face === 'heading' && t.weight === 600)
      const joined = names.map((t) => t.text).join(' ')
      expect(joined, `${style} photo=${photo !== null}`).toContain(MARIA)
      expect(names.some((t) => t.text.endsWith('…'))).toBe(false)
    }
  })

  it('never cuts the ORCID line, even when the affiliation and field are cut', () => {
    const long = 'Institute of Computational Research and Applied Sciences, Department of Information Engineering '
    const svg = cardSvg(card({ affiliation: long.slice(0, 160), field: long.slice(0, 120), name: 'Li' }), 'index_card')
    const orcid = textsOf(svg).find((t) => t.text.startsWith('ORCID'))!
    expect(orcid.text).toBe('ORCID 0009-0002-3023-0352 (not verified)')
    expect(svg).not.toContain('(not verified)…')
  })

  it.each(STYLES)('%s anchors Arabic at its left edge', (style) => {
    const svg = cardSvg(card({ name: 'مالك خنوسي', affiliation: 'باحث مستقل', field: null, orcid: null }), style)
    const rtl = textsOf(svg).filter((t) => t.rtl)
    expect(rtl.length).toBeGreaterThan(0)
    for (const t of rtl) {
      if (CENTRED.includes(style)) expect(t.anchor).toBe('middle')
      else {
        expect(t.anchor).toBe('end')
        expect(Math.abs(t.x - cq(6))).toBeLessThan(0.1)
      }
    }
  })

  it('keeps the first-page name 2cqw clear of the photo', () => {
    const svg = cardSvg(card({ photo: JPEG }), 'first_page')
    const photoX = Number(parse(svg).getElementsByTagName('image')[0].getAttribute('x'))
    for (const t of textsOf(svg).filter((x) => x.text === 'Malek Khannoussi' || x.text.startsWith('Malek'))) {
      expect(boxOf(t).right).toBeLessThanOrEqual(photoX - cq(2) + 0.2)
    }
  })
})

describe('citation graph', () => {
  const dots = (personId: string) => cardSvg(card({ personId }), 'citation_graph').match(/<circle[^>]*>/g)!

  it('draws the same graph for the same person and another one for someone else', () => {
    expect(dots('PL-A')).toEqual(dots('PL-A'))
    expect(dots('PL-A')).not.toEqual(dots('PL-B'))
  })

  it('keeps every dot on the card and right of the text', () => {
    for (const dot of dots(FULL_ID)) {
      const at = (name: string) => Number(dot.match(new RegExp(`${name}="([^"]+)"`))![1])
      expect(at('cx') - at('r')).toBeGreaterThanOrEqual(W * 0.62)
      expect(at('cx') + at('r')).toBeLessThanOrEqual(W)
      expect(at('cy') - at('r')).toBeGreaterThanOrEqual(0)
      expect(at('cy') + at('r')).toBeLessThanOrEqual(H)
    }
  })
})
