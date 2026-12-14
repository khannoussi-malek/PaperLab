import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { LensId } from '@/entities'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { lensNotice } from './lenses'
import type { LensReader } from './useLensReader'

/** The toolbar's lens while one is on: a Select of the API's lenses, then ◀ n/N ▶ over the lens's runs (spec §5). Full
 * paper is the normal state, so it shows nothing; `onFull` says this just went, with the keyboard that was in it. */
export function LensPicker({ reader, onFull }: { reader: LensReader; onFull?: () => void }) {
  const { lensId, lens, lenses, runCount, runIndex } = reader
  if (lensId === 'full') return null
  const notice = lens && lensNotice(lens, true, reader.headed)
  return (
    <div className="flex items-center gap-1">
      <Select value={lensId} onValueChange={(value) => {
          reader.pick(value as LensId)
          if (value === 'full') onFull?.()
        }}>
        {/* "Show:" so it reads as a filter on the pages, not a mode. */}
        <SelectTrigger size="sm" aria-label="Show sections" className="w-48 max-md:w-32">
          <span className="text-muted-foreground">Show:</span>
          <SelectValue placeholder="Full paper">{lens?.label}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {lenses.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {runCount > 0 && (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous lens section"
            disabled={runIndex === 0}
            onClick={() => reader.step(-1)}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <span className="lens-step min-w-10 text-center text-sm tabular-nums" aria-live="polite">
            {runIndex + 1}/{runCount}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next lens section"
            disabled={runIndex === runCount - 1}
            onClick={() => reader.step(1)}
          >
            <ChevronRight aria-hidden />
          </Button>
        </>
      )}
      {/* Always mounted, so a screen reader hears the line when a pick fills it. */}
      <span className="lens-empty max-w-64 text-xs leading-tight text-muted-foreground" aria-live="polite">
        {notice?.kind === 'empty' ? notice.text : ''}
      </span>
    </div>
  )
}
