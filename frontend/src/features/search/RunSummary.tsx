import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'

const day = (iso: string) => new Date(iso).toLocaleDateString('en', { dateStyle: 'medium' })

/** Names the run whose card is open above the hit list, or says the list spans every run. */
export function RunSummary({
  run,
  resultCount,
  hasRuns,
  onChangeRun,
  status,
  icon,
  children,
}: {
  run: { query_text: string; started_at: string } | null
  resultCount?: number
  hasRuns: boolean
  onChangeRun: () => void
  /** The run's state ("Finished", "Searching · 7 new in last batch"), leading the same line. */
  status?: string
  icon?: ReactNode
  /** Extras on the line: a stopped-early note, Continue. */
  children?: ReactNode
}) {
  return (
    <div className="flex items-center gap-2 border-b px-3 py-1 text-sm text-muted-foreground">
      {icon}
      <p className="min-w-0 flex-1">
        {run
          ? `${status ? `${status} · ` : ''}Active run: ${run.query_text} · run on ${day(run.started_at)}${
              resultCount === undefined ? '' : ` · ${resultCount.toLocaleString('en')} ${resultCount === 1 ? 'new result' : 'new results'}`
            }`
          : 'Showing results from every run'}
      </p>
      {children}
      {hasRuns && <Button variant="ghost" size="sm" onClick={onChangeRun}>Change run</Button>}
    </div>
  )
}
