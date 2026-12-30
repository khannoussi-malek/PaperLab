import { useState, type ReactNode } from 'react'
import type { SearchRun } from '@/entities'
import { Button } from '@/components/ui/button'
import { pausedText, runStatusText } from '@/features/search/continueText'
import { KnownPapersCheck } from '@/features/search/KnownPapersCheck'
import { SourceDetails, SourceTrouble } from '@/features/search/SourceResults'

/** "Finished", "Paused", or while it searches "Searching · 7 new in last batch". */
function stateText(run: SearchRun): string {
  if (pausedText(run)) return 'Paused'
  const word = runStatusText(run.status)
  if (graphOf(run)) return word // a citation search has no batches
  return run.status === 'running' ? `${word} · ${(run.stats_json?.last_batch_new_hits as number | undefined) ?? 0} new in last batch` : word
}

/** M92: a citation search's own stats (seeds, results, the error it failed on), absent for a keyword search. */
function graphOf(run: SearchRun): { error?: string } | undefined {
  return run.stats_json?.graph as { error?: string } | undefined
}

/** The open run on one line (what was searched, its state, what it added), a second line only if something went
 * wrong, and the rest behind Details. */
export function RunSummary({
  workspaceId,
  run,
  resultCount,
  onChangeRun,
  icon,
  children,
}: {
  workspaceId: string
  run: SearchRun
  resultCount?: number
  onChangeRun: () => void
  icon?: ReactNode
  /** An action on the line: Continue. */
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const added = resultCount === undefined ? '' : ` · ${resultCount.toLocaleString('en')} ${resultCount === 1 ? 'new result' : 'new results'}`
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-1 text-sm text-muted-foreground">
        {icon}
        <p className="min-w-40 flex-1">
          Search: <span className="font-medium text-foreground">{run.query_text}</span> · {stateText(run)}{added}
        </p>
        {children}
        <Button type="button" variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>Details</Button>
        <Button type="button" variant="ghost" size="sm" onClick={onChangeRun}>Change run</Button>
      </div>
      <SourceTrouble run={run} />
      {run.status === 'failed' && graphOf(run)?.error && (
        <p role="alert" className="border-b px-3 py-1 text-sm text-destructive">
          OpenAlex couldn't help: {graphOf(run)?.error}.
        </p>
      )}
      {open && <SourceDetails run={run}><KnownPapersCheck key={run.status} workspaceId={workspaceId} /></SourceDetails>}
    </>
  )
}
