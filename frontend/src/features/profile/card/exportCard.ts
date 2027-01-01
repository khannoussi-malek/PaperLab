// An <img> can't load the page's fonts, so the PNG gets them as data inside the SVG.
import atkinsonUrl from '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2?url'
import crimsonItalicUrl from '@fontsource-variable/crimson-pro/files/crimson-pro-latin-wght-italic.woff2?url'
import crimsonUrl from '@fontsource-variable/crimson-pro/files/crimson-pro-latin-wght-normal.woff2?url'

const WIDTH = 1012
const HEIGHT = 638
const FONTS = [
  { url: crimsonUrl, family: 'Crimson Pro Variable', style: 'normal' },
  { url: crimsonItalicUrl, family: 'Crimson Pro Variable', style: 'italic' },
  { url: atkinsonUrl, family: 'Atkinson Hyperlegible Next Variable', style: 'normal' },
]

/** base64 in chunks: one spread of a whole font file would overflow the call stack. */
function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

async function fontFace({ url, family, style }: (typeof FONTS)[number]): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Font ${family} (${style}) could not be loaded: HTTP ${res.status}`)
  const data = toBase64(new Uint8Array(await res.arrayBuffer()))
  return `@font-face{font-family:'${family}';font-style:${style};font-weight:200 900;src:url(data:font/woff2;base64,${data}) format('woff2')}`
}

function withFonts(svg: string, css: string): string {
  return svg.replace(/<svg\b[^>]*>/, (open) => `${open}<defs><style>${css}</style></defs>`)
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('The card could not be drawn as an image'))
    img.src = src
  })
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The card could not be exported as PNG'))), 'image/png'),
  )
}

/** The card as a 1012 x 638 PNG, drawn from the same SVG the screen shows. */
export async function exportCard(svg: string): Promise<Blob> {
  const css = (await Promise.all(FONTS.map(fontFace))).join('')
  const url = URL.createObjectURL(new Blob([withFonts(svg, css)], { type: 'image/svg+xml' }))
  try {
    const img = await loadImage(url)
    const canvas = document.createElement('canvas')
    canvas.width = WIDTH
    canvas.height = HEIGHT
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This browser has no canvas for the card export')
    ctx.drawImage(img, 0, 0, WIDTH, HEIGHT)
    return await toPng(canvas)
  } finally {
    URL.revokeObjectURL(url)
  }
}
