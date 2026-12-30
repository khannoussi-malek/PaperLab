import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { SavedSearchInbox } from '@/entities'
import {
  useContinueSearchRun,
  useFindThroughCitations,
  useSavedSearches,
  useSearchRun,
  useSearchRuns,
  useStartSearchRun,
  useStopSearchRun,
} from '@/services/queries'
import { Scene3D } from '@/features/scene3d/Scene3D'
import type { SearchRunStatus } from '@/features/scene3d/poses'
import { SearchControls } from '@/features/search/SearchControls'
import { HitTable } from '@/features/search/HitTable'
import { RunSummary } from '@/features/search/RunSummary'
import { Button } from '@/components/ui/button'
import { continueLabel, continueRefusal } from '@/features/search/continueText'
import { SearchSetup } from '@/features/search/SearchSetup'
import { useSearchSetupFolds } from '@/features/search/useSessionFold'
import { SuggestButton, SuggestStatus } from '@/features/search/Suggest'
import { useSuggestions } from '@/features/search/useSuggestions'

// Module level, so the scene never restarts on a re-render.
const loadSearchRunScene = () => import('@/features/scene3d/directors/searchRun')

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
  const fromPapers = useFindThroughCitations(workspaceId)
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
  const suggest = useSuggestions(workspaceId)
  const runsToggle = useRef<HTMLButtonElement>(null)
  const changeRun = () => {
    flushSync(() => {
      folds.setup[1](true)
      folds.runs[1](true)
    })
    runsToggle.current?.scrollIntoView({ block: 'nearest' })
    runsToggle.current?.focus()
  }

  // Suggest without criteria opens them and puts the cursor in the question.
  const addCriteria = () => {
    flushSync(() => {
      folds.setup[1](true)
      folds.criteria[1](true)
    })
    document.getElementById('screening-research_question')?.focus()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <SearchControls
        isRunning={run.data?.status === 'running'}
        onQueryChange={setQuery}
        error={startRun.error?.message ?? fromPapers.error?.message}
        // each clears the other's refusal, so the message shown is always the last action's
        onStart={(args) => {
          fromPapers.reset()
          startRun.mutate(args, { onSuccess: (created) => onRunIdChange(created.id) })
        }}
        onFromPapers={(references) => {
          startRun.reset()
          fromPapers.mutate(references, { onSuccess: (created) => onRunIdChange(created.id) })
        }}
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
      {run.data && (
        <RunSummary
          key={run.data.id}
          workspaceId={workspaceId}
          run={run.data}
          resultCount={runCount}
          onChangeRun={changeRun}
          icon={<Scene3D load={loadSearchRunScene} input={{ status: run.data.status as SearchRunStatus }} fallback={null} className="size-6 shrink-0" />}
        >
          {run.data.can_continue && (
            <Button
              variant="outline"
              size="sm"
              aria-label={continueLabel(run.data.sources_left)}
              title={continueLabel(run.data.sources_left)}
              disabled={continueRun.isPending}
              onClick={() => continueRun.mutate(run.data.id)}
            >
              Continue
            </Button>
          )}
        </RunSummary>
      )}
      {run.data && continueRun.error && continueRun.variables === run.data.id && (
        <div role="alert" className="border-b px-3 py-1 text-sm text-destructive">
          {continueRefusal(continueRun.error.message)}
        </div>
      )}
      <HitTable
        workspaceId={workspaceId}
        run={run.data}
        inbox={inbox ?? undefined}
        onLeaveInbox={() => setInbox(null)}
        // Any run at all, not "a run with results": only the newest runs are listed, and older ones may hold results.
        aiAction={!!runsQuery.data?.length && <SuggestButton suggest={suggest} onAddCriteria={addCriteria} />}
        aiStatus={<SuggestStatus suggest={suggest} />}
        unrated={suggest.unrated}
      />
    </div>
  )
}
