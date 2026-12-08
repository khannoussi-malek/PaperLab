import type { CSSProperties } from 'react'
import type { PaperMark } from '@/entities'
import { pdfRectToCss, type PdfRect } from '@/lib/coords'
import { markColor, markLabel } from './markSet'
import { provenanceLine } from './pass1'
import { useMarksLayer } from './marksLayer'

type Props = {
  /** The marks on this page. */
  marks: PaperMark[]
  scale: number
  /** A click opens the First pass tab on the mark. */
  onOpen: (mark: PaperMark) => void
}

const LINE_WIDTH = 2

/** One 2 px underline per rect, on its bottom edge: solid when kept, dashed when suggested. Never a fill. Hidden with the layer switch off. */
export function PaperMarkUnderlines({ marks, scale, onOpen }: Props) {
  const [on] = useMarksLayer()
  if (!on) return null
  return (
    <>
      {marks.flatMap((mark) =>
        (mark.bbox as PdfRect[]).map((rect, r) => {
          const box = pdfRectToCss(rect, scale)
          const style: CSSProperties = {
            left: box.left,
            top: box.top + box.height - LINE_WIDTH,
            width: box.width,
            height: LINE_WIDTH,
            borderBottom: `${LINE_WIDTH}px ${mark.state === 'kept' ? 'solid' : 'dashed'} ${markColor(mark.category)}`,
          }
          return (
            <div
              key={`${mark.id}-${r}`}
              data-mark-id={mark.id}
              aria-hidden
              title={`${markLabel(mark.category)} · ${provenanceLine(mark)}`}
              onClick={() => onOpen(mark)}
              className="pointer-events-auto absolute cursor-pointer"
              style={style}
            />
          )
        }),
      )}
    </>
  )
}
