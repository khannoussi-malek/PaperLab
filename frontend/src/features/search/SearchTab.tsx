import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { SavedSearchInbox, SearchRun } from '@/entities'
import { useContinueSearchRun, useSavedSearches, useSearchRun, useSearchRuns, useStartSearchRun, useStopSearchRun } from '@/services/queries'
import { Scene3D } from '@/features/scene3d/Scene3D'
import type { SearchRunStatus } from '@/features/scene3d/poses'
import { SearchControls } from '@/features/search/SearchControls'
import { HitTable } from '@/features/search/HitTable'
import { RunSummary } from '@/features/search/RunSummary'
import { Button } from '@/components/ui/button'
import { continueLabel, continueRefusal, pausedText, runStatusText } from '@/features/search/continueText'
import { SearchSetup } from '@/features/search/SearchSetup'
import { useSearchSetupFolds } from '@/features/search/useSessionFold'
import { SourceResults } from '@/features/search/SourceResults'

// Module level, so the scene never restarts on a re-render.
const loadSearchRunScene = () => import('@/features/scene3d/directors/searchRun')

/** "Finished", or while it searches "Searching · 7 new in last batch". */
function statusLine(run: SearchRun): string {
  const word = pausedText(run) ?? runStatusText(run.status)
  return run.status === 'running' ? `${word} · ${(run.stats_json?.last_batch_new_hits as number | undefined) ?? 0} new in last batch` : word
}

/** `runId` lives in the URL (I1), not local state, so a reload keeps the active run instead of losing it — the
 * caller (WorkspacePage) reads it from the route and reports a new one back via `onRunIdChange`. */
export function SearchTab({
  workspaceId,
  runId,
  onRunIdChange,
}: {
  workspaceId: string
  runId: string | null
  onRunIdChange: (runId: string) => void
}) {
  const startRun = useStartSearchRun(workspaceId)
  const stopRun = useStopSearchRun(workspaceId)
  const continueRun = useContinueSearchRun(workspaceId)
  const run = useSearchRun(workspaceId, runId)
  const [query, setQuery] = useState('')
  const [inbox, setInbox] = useState<SavedSearchInbox | null>(null)
  const runsQuery = useSearchRuns(workspaceId)
  const runCount = runsQuery.data?.find((r) => r.id === runId)?.hit_count
  const saved = useSavedSearches(workspaceId)
  // A first visit (no runs, nothing saved) opens Search setup: there is nothing below it yet.
  const folds = useSearchSetupFolds(workspaceId, runsQuery.data?.length === 0 && saved.data?.length === 0)
  const runsToggle = useRef<HTMLButtonElement>(null)
  const changeRun = () => {
    flushSync(() => {
      folds.setup[1](true)
      folds.runs[1](true)
    })
    runsToggle.current?.scrollIntoView({ block: 'nearest' })
    runsToggle.current?.focus()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <SearchControls
        isRunning={run.data?.status === 'running'}
        onQueryChange={setQuery}
        error={startRun.error?.message}
        onStart={(args) => startRun.mutate(args, { onSuccess: (created) => onRunIdChange(created.id) })}
        onStop={() => runId && stopRun.mutate(runId)}
      />
      <SearchSetup
        workspaceId={workspaceId}
        folds={folds}
        currentQuery={query}
        runId={runId}
        onRunIdChange={onRunIdChange}
        onShowNew={setInbox}
        runsToggle={runsToggle}
      />
      <RunSummary
        run={run.data ?? null}
        resultCount={runCount}
        hasRuns={(runsQuery.data?.length ?? 0) > 0}
        onChangeRun={changeRun}
        status={run.data ? statusLine(run.data) : undefined}
        icon={run.data && (
          <Scene3D load={loadSearchRunScene} input={{ status: run.data.status as SearchRunStatus }} fallback={null} className="size-6 shrink-0" />
        )}
      >
        {run.data?.stats_json?.cut_short === true && run.data.stopped_at && (
          <span>
            Stopped early after {Math.round((Date.parse(run.data.stopped_at) - Date.parse(run.data.started_at)) / 60000)} min —{' '}
            {((run.data.stats_json.unfinished_sources as string[] | undefined) ?? []).length} sources not finished
          </span>
        )}
        {run.data?.can_continue && (
          <Button
            variant="outline"
            size="sm"
            aria-label={continueLabel(run.data.sources_left)}
            disabled={continueRun.isPending}
            onClick={() => continueRun.mutate(run.data.id)}
          >
            Continue
          </Button>
        )}
      </RunSummary>
      {run.data && continueRun.error && continueRun.variables === run.data.id && (
        <div role="alert" className="border-b px-3 py-1 text-sm text-destructive">
          {continueRefusal(continueRun.error.message)}
        </div>
      )}
      {run.data && <SourceResults run={run.data} />}
      <HitTable workspaceId={workspaceId} run={run.data} inbox={inbox ?? undefined} onLeaveInbox={() => setInbox(null)} />
    </div>
  )
}
