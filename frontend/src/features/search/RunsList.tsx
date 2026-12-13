import { useState } from 'react'
import { useContinueSearchRun, useSearchRuns } from '@/services/queries'
import { Button } from '@/components/ui/button'
import { Term } from '@/components/Term'
import { cn } from '@/lib/utils'
import { plural } from '@/entities/chartMeta'
import { relative } from '@/features/search/schedule'
import { snowballLine } from '@/entities/snowballText'
import { continueLabel, continueRefusal, pausedText, runStatusText } from '@/features/search/continueText'

/** The workspace's recent search runs, collapsed under Saved searches; picking one opens it (its id goes in the URL). */
export function RunsList({
  workspaceId,
  runId,
  onSelect,
  open: openProp,
  onOpenChange,
  toggleRef,
}: {
  workspaceId: string
  runId: string | null
  onSelect: (runId: string) => void
  /** Optional control from the parent (e.g. "Change run"); without it the list tracks its own state. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Lets the parent scroll to and focus the "Runs (N)" toggle. */
  toggleRef?: React.Ref<HTMLButtonElement>
}) {
  const runs = useSearchRuns(workspaceId).data ?? []
  const cont = useContinueSearchRun(workspaceId)
  const [ownOpen, setOwnOpen] = useState(false)
  const open = openProp ?? ownOpen
  const setOpen = onOpenChange ?? setOwnOpen
  if (runs.length === 0) return null

  return (
    <section aria-label="Runs" className="grid gap-2 border-b px-3 py-2 text-sm">
      <div className="flex items-center gap-2">
        <Button ref={toggleRef} variant="ghost" size="sm" className="justify-start" aria-expanded={open} onClick={() => setOpen(!open)}>
          Runs ({runs.length})
        </Button>
        <Term term="run"><span className="sr-only">What is a run?</span></Term>
      </div>
      {open &&
        runs.map((r) => {
          const snow = r.snowball ? snowballLine(r.snowball) : null
          return (
          <div key={r.id} data-run={r.id} className="grid gap-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-current={r.id === runId ? 'true' : undefined}
              onClick={() => onSelect(r.id)}
              className={cn('flex min-w-0 flex-1 items-center gap-2 rounded-md border px-3 py-2 text-left hover:bg-muted', r.id === runId && 'bg-muted')}
            >
              <span className="min-w-0 flex-1 truncate font-medium">{r.query_text}</span>
              <span className="text-xs text-muted-foreground">
                {r.outcome === 'partial' && 'Partial search · '}
                {pausedText(r) ?? runStatusText(r.status)} · {relative(r.started_at)} · {plural(r.hit_count, 'new result')}
              </span>
            </button>
            {r.can_continue && (
              <Button
                variant="outline"
                size="sm"
                aria-label={continueLabel(r.sources_left)}
                disabled={cont.isPending && cont.variables === r.id}
                onClick={() => cont.mutate(r.id)}
              >
                Continue
              </Button>
            )}
          </div>
          {cont.error && cont.variables === r.id && (
            <p role="alert" className="text-sm text-destructive">{continueRefusal(cont.error.message)}</p>
          )}
          {snow && <p className="px-3 text-xs text-muted-foreground">{snow.counts}</p>}
          {snow?.error && <p role="alert" className="px-3 text-sm text-destructive">{snow.error}</p>}
          </div>
          )
        })}
    </section>
  )
}
