import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'
import type { Hit, HitReviewUpdate } from '@/entities'
import { HitContextMenu, HitMenu } from '@/features/search/HitMenu'
import { rowStatus } from '@/features/search/hitReview'
import { ROW_HEIGHT_NARROW } from '@/features/search/hitTableLayout'
import { StatusDot } from '@/features/search/StatusDot'
import { VenueChip } from '@/features/search/VenueChip'

/** One positioned row of the virtualized hit list: a title, its byline and one status. The rest is in the side panel
 * and, where that is hidden (below lg), in the row's menu. */
export function HitRow({
  hit,
  index,
  start,
  size,
  narrow,
  selected,
  checked,
  measureRef,
  acceptPending,
  onToggleChecked,
  onSelect,
  onAccept,
  onReview,
  onSnowball,
}: {
  hit: Hit
  index: number
  start: number
  size: number
  narrow: boolean
  selected: boolean
  checked: boolean
  measureRef?: (element: Element | null) => void
  acceptPending: boolean
  onToggleChecked: (hitId: string) => void
  onSelect: (hitId: string) => void
  onAccept: (hitId: string) => void
  onReview: (hitId: string, body: HitReviewUpdate) => void
  onSnowball: (hitId: string) => void
}) {
  const byline = [hit.authors?.slice(0, 3).join(', '), hit.year].filter(Boolean).join(' · ')
  const menu = { hit, onReview, onSnowball, onAccept, acceptPending }
  return (
    <HitContextMenu {...menu}>
      <div
        className={cn(
          'flex w-full cursor-pointer items-center gap-2 border-b px-3 text-sm hover:bg-muted',
          narrow && 'flex-wrap content-center gap-y-1 py-1.5',
          selected && 'bg-muted',
        )}
        // Narrow rows are measured, so one that needs a third line grows instead of spilling over the next.
        // Desktop rows keep their fixed single line.
        ref={measureRef}
        data-index={narrow ? index : undefined}
        style={{
          position: 'absolute', top: start, width: '100%',
          ...(narrow ? { minHeight: ROW_HEIGHT_NARROW } : { height: size }),
        }}  // fmt: skip
        aria-selected={selected}
        onClick={() => onSelect(hit.id)}
        onFocus={() => onSelect(hit.id)}
      >
        <Checkbox
          aria-label={`Select ${hit.title ?? hit.normalized_title}`}
          checked={checked}
          onCheckedChange={() => onToggleChecked(hit.id)}
          onClick={(event) => event.stopPropagation()}
          className="shrink-0"
        />
        <span className={cn('flex-1 truncate', narrow && 'basis-[calc(100%-2rem)]')}>
          {hit.title ?? hit.normalized_title}
          {byline && <span className="text-muted-foreground"> · {byline}</span>}
        </span>
        <VenueChip tier={hit.venue_tier} rank={hit.venue_rank} queryMatch={hit.query_match} graphLinks={hit.graph_links} />
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
          <StatusDot status={hit.stage1_status} />
          {rowStatus(hit)}
        </span>
        <HitMenu {...menu} />
      </div>
    </HitContextMenu>
  )
}
