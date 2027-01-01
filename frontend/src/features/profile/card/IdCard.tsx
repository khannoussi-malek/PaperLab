import { useEffect, useState } from 'react'
import type { Profile } from '@/entities'
import { estimateWidth, type Measure } from './fitText'
import { cardSvg, type CardStyle } from './cardSvg'
import { canvasMeasure } from './measure'

/** The card's data from the saved profile. Blank fields stay null: cardSvg leaves no gap for them. */
function cardDataOf(profile: Profile, photo: string | null, qrSvg: string | null) {
  return {
    name: profile.name,
    affiliation: profile.affiliation,
    field: profile.field,
    orcid: profile.orcid,
    personId: profile.person_id,
    shortId: profile.short_id,
    photo,
    qrSvg,
  }
}

/** The card as SVG text, in the given style. The screen and the PNG export both draw this one string. */
export function cardMarkup(profile: Profile, photo: string | null, qrSvg: string | null, style: CardStyle, measure: Measure) {
  return cardSvg(cardDataOf(profile, photo, qrSvg), style, measure)
}

/** True once the fonts are loaded, so text is measured in the fonts it is drawn in. Without document.fonts (jsdom), it is true at once. */
function useFontsReady(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let live = true
    void (document.fonts?.ready ?? Promise.resolve()).then(() => {
      if (live) setReady(true)
    })
    return () => {
      live = false
    }
  }, [])
  return ready
}

type Props = { profile: Profile; photo: string | null; qrSvg: string | null; style: CardStyle }

/** The ID card, scaled to its container. */
export function IdCard({ profile, photo, qrSvg, style }: Props) {
  const fontsReady = useFontsReady()
  const svg = cardMarkup(profile, photo, qrSvg, style, fontsReady ? canvasMeasure : estimateWidth)
  const name = profile.name?.trim() || 'Your name'
  // Our own SVG: cardSvg escapes every user's text, and the QR comes from this server, so inner HTML is safe here.
  return (
    <div
      role="img"
      aria-label={`PaperLab ID card: ${name}, ID ${profile.short_id}`}
      className="w-full [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
