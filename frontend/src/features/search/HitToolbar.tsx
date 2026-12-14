import { Ellipsis, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { glass } from '@/components/glass'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { NO_IMPORT_REASON } from '@/features/search/hitTableLayout'

/** The one bar above the hit list: select-all, the filter box, the count, the order, then what to do with the results.
 * Clearing is rare and destructive, so it waits behind More. */
export function HitToolbar({
  allVisibleChecked,
  someVisibleChecked,
  onToggleCheckAll,
  visibleCount,
  totalCount,
  more,
  wholePool,
  filter,
  filterText,
  onFilterTextChange,
  onFilterKeyDown,
  sortControl,
  aiAction,
  listLoading,
  importLabel,
  importDisabled,
  poolUnsettled,
  importPending,
  onImport,
  clearPending,
  onClearOld,
}: {
  allVisibleChecked: boolean
  someVisibleChecked: boolean
  onToggleCheckAll: () => void
  visibleCount: number
  totalCount: number
  /** More pages wait to load, so the count is not the total. */
  more: boolean
  /** The list holds every search's results, not one saved search's new finds. */
  wholePool: boolean
  filter: string
  filterText: string
  onFilterTextChange: (text: string) => void
  onFilterKeyDown: (event: React.KeyboardEvent) => void
  sortControl: ReactNode
  aiAction?: ReactNode
  listLoading: boolean
  importLabel: string
  importDisabled: boolean
  poolUnsettled: boolean
  importPending: boolean
  onImport: () => void
  clearPending: boolean
  onClearOld: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-3 py-2 text-sm">
      <Checkbox
        aria-label="Select all visible results"
        checked={someVisibleChecked && !allVisibleChecked ? 'indeterminate' : allVisibleChecked}
        onCheckedChange={onToggleCheckAll}
        disabled={visibleCount === 0}
        className="shrink-0"
      />
      <label className="flex min-w-40 max-w-xs flex-1 items-center gap-2">
        <span className="sr-only">Search results</span>
        <input
          type="text"
          value={filterText}
          onChange={(event) => onFilterTextChange(event.target.value)}
          onKeyDown={onFilterKeyDown}
          placeholder="Search by title or abstract…"
          aria-label="Search results"
          className="h-8 w-full rounded-lg border bg-background px-2 text-sm"
        />
      </label>
      <span className="text-xs text-muted-foreground tabular-nums">
        {/* not "0 results" while loading: a big ranked pool takes seconds */}
        {listLoading ? 'Loading results…' : countText({ filter, visibleCount, totalCount, more, wholePool })}
      </span>
      {sortControl}
      <div className="ml-auto flex flex-wrap items-center gap-2 max-sm:gap-1 max-sm:[&>*]:px-2">
      {aiAction}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={importDisabled || importPending}
        title={importDisabled && !poolUnsettled ? NO_IMPORT_REASON : undefined}
        aria-describedby={importDisabled && !poolUnsettled ? 'import-none-reason' : undefined}
        onClick={onImport}
      >
        {importLabel}
      </Button>
      {importDisabled && !poolUnsettled && (
        <span id="import-none-reason" className="sr-only">
          {NO_IMPORT_REASON}
        </span>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" size="icon-sm" variant="ghost" aria-label="More" title="More" className="text-muted-foreground">
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className={cn(glass, 'w-56 bg-glass-strong ring-glass-border')}>
          <DropdownMenuItem
            disabled={clearPending}
            title="Clears results not yet imported, from every run"
            onSelect={() => {
              if (window.confirm('Clear every result not yet imported? Papers already in your corpus stay untouched.')) {
                onClearOld()
              }
            }}
          >
            <Trash2 aria-hidden />
            Clear old results
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      </div>
    </div>
  )
}

/** "50+ results from all searches"; while a filter narrows them, "3 of 50+ results". */
function countText({ filter, visibleCount, totalCount, more, wholePool }: {
  filter: string
  visibleCount: number
  totalCount: number
  more: boolean
  wholePool: boolean
}) {
  const total = `${totalCount.toLocaleString('en')}${more ? '+' : ''} ${totalCount === 1 && !more ? 'result' : 'results'}`
  if (filter) return `${visibleCount.toLocaleString('en')} of ${total}`
  return wholePool ? `${total} from all searches` : total
}
