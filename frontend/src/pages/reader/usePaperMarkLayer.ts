import { useState } from 'react'
import type { PaperMark } from '@/entities'
import type { PdfRect } from '@/lib/coords'
import type { ReaderTab } from '@/router/route'
import { usePaperMarks } from '@/services/queries/marks'
import { useMarksLayer } from '@/features/pass1/marksLayer'

/** The reader's paper marks: the PDF underlines (and their switch), a click on one opens the First pass tab on it, and a row's jump flashes its passage. */
export function usePaperMarkLayer(paperId: string, showTab: (tab: ReaderTab) => void, flashChunk: (page: number, rects: PdfRect[]) => void) {
  const [focusMarkId, setFocusMarkId] = useState<string | null>(null)
  const [layerOn, setLayerOn] = useMarksLayer()
  const marks = usePaperMarks(paperId).data?.marks ?? []
  return {
    marks,
    layerOn,
    setLayerOn,
    focusMarkId,
    openMark: (mark: PaperMark) => {
      setFocusMarkId(mark.id)
      showTab('pass1')
    },
    jumpMark: (mark: PaperMark) => flashChunk(mark.page, mark.bbox as PdfRect[]),
  }
}
