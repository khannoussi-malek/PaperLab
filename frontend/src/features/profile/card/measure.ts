import { estimateWidth, type Measure, type MeasureFace } from './fitText'

// The same families and weights the page and the export use, so the canvas measures what is drawn.
const FONTS: Record<MeasureFace, string> = {
  heading: "600 100px 'Crimson Pro Variable', Georgia, serif",
  'heading-italic': "italic 400 100px 'Crimson Pro Variable', Georgia, serif",
  body: "400 100px 'Atkinson Hyperlegible Next Variable', system-ui, sans-serif",
  'body-bold': "600 100px 'Atkinson Hyperlegible Next Variable', system-ui, sans-serif",
}

let ctx: CanvasRenderingContext2D | null | undefined

/** Exact widths from the browser's own text shaping. Call after document.fonts.ready, or widths use fallback fonts. */
export const canvasMeasure: Measure = (text, size, face = 'body') => {
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return estimateWidth(text, size, face) // no canvas (e.g. jsdom): the estimate is the safe fallback
  ctx.font = FONTS[face]
  return (ctx.measureText(text).width * size) / 100 // measured at 100 units, scaled to the size asked for
}
