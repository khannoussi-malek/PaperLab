import { useCallback, useState, type Ref } from 'react'
import { flushSync } from 'react-dom'
import type { SavedSearchInbox } from '@/entities'
import { plural } from '@/entities/chartMeta'
import { useSavedSearches, useScreeningState, useSearchRuns } from '@/services/queries'
import { SavedSearches } from '@/features/search/SavedSearches'
import { RunsList } from '@/features/search/RunsList'
import { ScreeningCriteria, ScreeningSuggest } from '@/features/search/ScreeningAssist'
import { criteriaSet, newResults, newResultsText } from '@/features/search/searchSetupText'
import type { SearchSetupFolds } from '@/features/search/useSessionFold'

type Props = {
  workspaceId: string
  folds: SearchSetupFolds
  currentQuery: string
  runId: string | null
  onRunIdChange: (runId: string) => void
  onShowNew: (inbox: SavedSearchInbox) => void
  runsToggle: Ref<HTMLButtonElement>
}

/** Saved searches, runs and screening criteria folded behind one line that still says each one's state; the
 * Suggest action stays outside, since it is something to do, not something to set up. */
export function SearchSetup({ workspaceId, folds, currentQuery, runId, onRunIdChange, onShowNew, runsToggle }: Props) {
  const saved = useSavedSearches(workspaceId).data
  const runs = useSearchRuns(workspaceId).data
  const screening = useScreeningState(workspaceId).data
  const [unsaved, setUnsaved] = useState(false)
  const [setupOpen, setSetupOpen] = folds.setup
  const fresh = newResults(saved ?? [])
  const [, setSaved] = folds.saved
  const [, setCriteria] = folds.criteria
  const openSaved = useCallback(() => {
    setSetupOpen(true)
    setSaved(true)
  }, [setSetupOpen, setSaved])
  // The hint under Suggest opens the criteria and puts the cursor in the question.
  const addCriteria = () => {
    flushSync(() => {
      setSetupOpen(true)
      setCriteria(true)
    })
    document.getElementById('screening-research_question')?.focus()
  }
  return (
    <>
      <details open={setupOpen} onToggle={(event) => setSetupOpen(event.currentTarget.open)} className="border-b px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium">
          Search setup
          <span className="font-normal text-muted-foreground">
            {/* A part stays out until it has loaded, so the line never says "no runs" by mistake. */}
            {saved && ` · ${saved.length ? `${saved.length} saved` : 'none saved'}`}
            {fresh > 0 && <>{' · '}<span className="rounded-full bg-primary/15 px-1.5 text-xs font-medium tabular-nums text-foreground">{newResultsText(fresh)}</span></>}
            {runs && ` · ${runs.length ? plural(runs.length, 'run') : 'no runs'}`}
            {screening && ` · criteria ${unsaved ? 'not saved' : criteriaSet(screening) ? 'set' : 'not set'}`}
          </span>
        </summary>
        <div className="mt-2 grid gap-1 [&>*]:px-0">
          <SavedSearches
            workspaceId={workspaceId}
            currentQuery={currentQuery}
            onRunStarted={onRunIdChange}
            onShowNew={onShowNew}
            open={folds.saved[0]}
            onOpenChange={folds.saved[1]}
            onActionError={openSaved}
          />
          <RunsList workspaceId={workspaceId} runId={runId} onSelect={onRunIdChange} open={folds.runs[0]} onOpenChange={folds.runs[1]} toggleRef={runsToggle} />
          <ScreeningCriteria workspaceId={workspaceId} open={folds.criteria[0]} onOpenChange={folds.criteria[1]} onUnsavedChange={setUnsaved} />
        </div>
      </details>
      {/* Any run at all, not "a run with results": only the newest runs are listed, and older ones may hold results. */}
      {!!runs?.length && <ScreeningSuggest workspaceId={workspaceId} onAddCriteria={addCriteria} />}
    </>
  )
}
