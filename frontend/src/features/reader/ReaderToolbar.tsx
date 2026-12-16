import { useState, type ReactNode } from 'react'
import type { Paper } from '@/entities'
import { Frame, PanelRight, Table2, X, ZoomIn, ZoomOut, type LucideIcon } from 'lucide-react'
import { glass } from '@/components/glass'
import { ModeToggle } from '@/components/mode-toggle'
import { delayedIn } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ReadingChip } from '@/features/triage/ReadingChip'
import { PaperDetailsDialog } from './PaperDetailsDialog'
import { focusReaderTools, ReaderTools } from './ReaderTools'
import { UnusualBadges } from './SourceBadges'
import { ZOOM_STEPS } from './zoom'

type Props = {
  paper: Paper | undefined
  zoomIndex: number
  onZoomChange: (index: number) => void
  /** Whether dragging on the pages draws a box to capture a table. */
  capturing: boolean
  onCaptureChange: (on: boolean) => void
  /** Whether dragging on the pages draws a box on a figure to note. */
  drawingFigure: boolean
  onDrawingFigureChange: (on: boolean) => void
  /** Opens the Read tab on the reader's next pass (the reading chip). */
  onOpenReading: () => void
  /** The lens that is on, with its steps (M16); nothing on Full paper. Shown only with a PDF, like the lens menu. */
  lensControl?: ReactNode
  lensItems?: ReactNode
  /** The paper's tags for the Tools menu; the page supplies them so the toolbar stays free of data hooks. */
  tagItems?: ReactNode
  /** Where the back link goes: the page the reader was opened from. */
  back?: { href: string; label: string }
  /** On a phone the side panel covers the pages, so it opens from here. */
  onOpenPanel?: () => void
}

/** A drawing mode that is on: pressed, and one press switches it off (as Esc does). */
function ModeOn({ icon: Icon, label, onOff }: { icon: LucideIcon; label: string; onOff: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-pressed
      title="Draw a box on the page. Esc or a click here stops."
      className="shrink-0 border-primary bg-primary/10 text-primary"
      onClick={() => {
        onOff()
        focusReaderTools()
      }}
    >
      <Icon aria-hidden />
      {label}
      <X aria-hidden />
    </Button>
  )
}

const LIBRARY = { href: '#/', label: 'Library' }

export function ReaderToolbar({ paper, zoomIndex, onZoomChange, capturing, onCaptureChange, drawingFigure, onDrawingFigureChange, onOpenReading, lensControl, lensItems, tagItems, back = LIBRARY, onOpenPanel }: Props) {
  const [editing, setEditing] = useState(false)
  const title = paper?.title
  // A paper saved without its PDF has no pages to zoom or capture from; while it loads, the controls show as usual.
  const pages = paper?.has_pdf !== false
  return (
    // Where a lens or a drawing mode that is on leaves the title no room, the bar takes a second line.
    <header data-glass-area="reader" className={cn('col-span-full flex min-h-11 flex-wrap items-center gap-1 border-b border-glass-border px-2', glass)}>
      <Button variant="ghost" size="sm" asChild className="shrink-0 text-muted-foreground">
        <a href={back.href}>← <span className="max-md:sr-only">{back.label}</span></a>
      </Button>
      <h1 className={cn('mx-1.5 min-w-28 flex-1 truncate font-heading text-base leading-none font-semibold', title === undefined && delayedIn)} title={title}>
        {title ?? 'Loading…'}
      </h1>
      {paper && (
        // A phone has no room beside the title: there they take the second line. Nothing to say takes no line.
        <div className="flex shrink-0 items-center gap-1 whitespace-nowrap empty:hidden max-md:order-last max-md:w-full max-md:px-1.5 max-md:pb-1.5">
          <UnusualBadges paper={paper} />
        </div>
      )}
      {paper && <ReadingChip paper={paper} onOpen={onOpenReading} />}
      {pages && lensControl}
      {pages && capturing && <ModeOn icon={Table2} label="Capture table" onOff={() => onCaptureChange(false)} />}
      {pages && drawingFigure && <ModeOn icon={Frame} label="Note on figure" onOff={() => onDrawingFigureChange(false)} />}
      {pages && (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom out"
            disabled={zoomIndex === 0}
            onClick={() => onZoomChange(Math.max(0, zoomIndex - 1))}
          >
            <ZoomOut aria-hidden />
          </Button>
          <span className="zoom-level min-w-12 text-center text-sm tabular-nums max-md:hidden">
            {Math.round(ZOOM_STEPS[zoomIndex] * 100)}%
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom in"
            disabled={zoomIndex === ZOOM_STEPS.length - 1}
            onClick={() => onZoomChange(Math.min(ZOOM_STEPS.length - 1, zoomIndex + 1))}
          >
            <ZoomIn aria-hidden />
          </Button>
        </>
      )}
      {paper && (
        <ReaderTools
          onCapture={pages ? () => onCaptureChange(true) : undefined}
          onDrawFigure={pages ? () => onDrawingFigureChange(true) : undefined}
          onEditDetails={() => setEditing(true)}
          lensItems={pages && lensItems}
          tagItems={tagItems}
        />
      )}
      {onOpenPanel && (
        <Button variant="ghost" size="icon-sm" aria-label="Notes, chat and more" className="md:hidden" onClick={onOpenPanel}>
          <PanelRight aria-hidden />
        </Button>
      )}
      <ModeToggle />
      {paper && editing && (
        <PaperDetailsDialog
          paper={paper}
          onClose={() => {
            setEditing(false)
            focusReaderTools()
          }}
        />
      )}
    </header>
  )
}
