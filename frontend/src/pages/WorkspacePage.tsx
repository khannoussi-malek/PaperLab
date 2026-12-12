import { useEffect, useRef } from 'react'
import { ReviewTab } from './workspace/ReviewTab'
import { useSnowballNext, useWorkspace } from '@/services/queries'
import { AppShell, shellTitle } from '@/layout/AppShell'
import { glass } from '@/components/glass'
import { delayedIn, fadeIn } from '@/components/motion'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { ManualAcquisitionTab } from '@/features/search/ManualAcquisitionTab'
import { PrismaTab } from '@/features/search/PrismaTab'
import { ReadingQueueTab } from '@/features/search/ReadingQueueTab'
import { ScreeningTab } from '@/features/search/ScreeningTab'
import { SearchTab } from '@/features/search/SearchTab'
import { SnowballTreeTab } from '@/features/snowball-tree/SnowballTreeTab'
import { EvidenceTab } from '@/features/evidence/EvidenceTab'
import { ManuscriptList } from '@/features/manuscripts/ManuscriptList'
import { workspaceHref, type TagMatch, type WorkspaceTab } from '@/router/route'
import { cn } from '@/lib/utils'
import { WorkspaceChat } from '@/features/workspaces/WorkspaceChat'
import { ExportCitationsMenu } from '@/features/workspaces/ExportCitationsMenu'
import { PackageRecordLink } from '@/features/workspaces/PackageDialogs'
import { WorkspaceNotes } from '@/features/workspaces/WorkspaceNotes'
import { WorkspacePapers } from '@/features/workspaces/WorkspacePapers'
import { countsLine } from '@/features/workspaces/workspaceMeta'
import { useStepCounts } from '@/features/workspaces/useStepCounts'
import { WorkspaceTabBar } from '@/features/workspaces/WorkspaceTabBar'
import { topTab, type TopTab } from '@/features/workspaces/workspaceTabs'
import { MakeEditableBanner } from '@/features/workspaces/MakeEditable'
import { ReadOnlyContext } from '@/features/workspaces/readOnlyContext'

// Every tab stays mounted, so each keeps its scroll position across a switch, and fades in each time it is shown,
// like the reader's panels. `text-base` undoes TabsContent's `text-sm`.
const panel = cn('min-h-0 flex-1 overflow-auto text-base data-[state=inactive]:hidden', fadeIn)

/** A workspace's home: its name and counts over six tabs (the last, Systematic review, holds the five steps), inside the app shell. `runId` is the
 * active search run, read from the URL (I1) so SearchTab survives a reload instead of resetting to no run. */
type PageProps = { workspaceId: string; tab: WorkspaceTab; runId: string | null; tags: string[]; match: TagMatch }

export function WorkspacePage({ workspaceId, tab, runId, tags, match }: PageProps) {
  const workspace = useWorkspace(workspaceId)
  const stepCounts = useStepCounts(workspaceId)
  const toSnowball = useSnowballNext(workspaceId).data?.length
  // A tab switch is a history entry (assign), so Back returns to the previous tab; tag and run changes replace, so
  // they don't flood history. Carries the current runId along so switching tabs and back (or a reload from another
  // tab) doesn't drop it.
  const onTagsChange = (next: string[], nextMatch: TagMatch) =>
    window.location.replace(workspaceHref(workspaceId, 'papers', runId, { tags: next, match: nextMatch }))
  const showTab = (next: WorkspaceTab) => window.location.assign(workspaceHref(workspaceId, next, runId))
  // "Systematic review" reopens the step last shown on this page, else the first one.
  const lastStep = useRef<WorkspaceTab>('search')
  if (topTab(tab) === 'review') lastStep.current = tab
  const showTop = (next: TopTab) => showTab(next === 'review' ? lastStep.current : next)
  // SearchTab reports a new run id here instead of holding it in local state, so the URL (and a reload) stays in
  // sync with whatever run is actually active.
  const setRunId = (next: string) => window.location.replace(workspaceHref(workspaceId, 'search', next))
  const title = workspace.data?.name ?? (workspace.data === null ? 'Workspace not found' : 'Loading…')

  // The page is keyed by workspace, so opening another one remounts it from scratch and whatever a click or the
  // rail's own "New workspace" flow just focused is gone with the old tree. Land focus on the heading instead: it's
  // the one thing every arrival at this page has in common.
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => headingRef.current?.focus(), [])

  return (
    <ReadOnlyContext.Provider value={workspace.data?.read_only === true}>
    <AppShell
      fills
      title={
        <h1
          ref={headingRef}
          tabIndex={-1}
          // `focus:` (not `focus-visible:`), so this always shows: it's not Tab-reachable, so the only way here is
          // our own arrival focus or a direct click, and `:focus-visible` can go unset for either depending on
          // what the user did just before landing (a mouse click earlier in the flow is enough to suppress it).
          className={cn(
            shellTitle,
            'rounded-sm py-0.5 outline-none focus:ring-3 focus:ring-ring/50',
            workspace.data === undefined && delayedIn,
          )}
          title={title}
        >
          {title}
        </h1>
      }
      actions={
        workspace.data && (
          <>
            <PackageRecordLink workspaceId={workspaceId} />
            <ExportCitationsMenu workspaceId={workspaceId} paperCount={workspace.data.paper_count} />
          </>
        )
      }
      status={workspace.data && countsLine(workspace.data.paper_count, workspace.data.note_count)}
    >
      {workspace.error && (
        <Alert variant="destructive" className={cn('self-start border-glass-border', glass)}>
          <AlertDescription>{workspace.error.message}</AlertDescription>
        </Alert>
      )}
      {workspace.data === null && (
        <p className="text-muted-foreground">This workspace doesn't exist. It may have been deleted.</p>
      )}
      {workspace.data?.read_only && <MakeEditableBanner workspace={workspace.data} />}
      {workspace.data && (
        <Tabs value={topTab(tab)} onValueChange={(value) => showTop(value as TopTab)} className="min-h-0 min-w-0 flex-1 gap-4">
          <WorkspaceTabBar active={topTab(tab)} counts={{ papers: workspace.data.paper_count, notes: workspace.data.note_count }} />
          <TabsContent value="papers" forceMount className={panel}>
            <WorkspacePapers workspaceId={workspaceId} tags={tags} match={match} onTagsChange={onTagsChange} />
          </TabsContent>
          <TabsContent value="notes" forceMount className={panel}>
            <WorkspaceNotes workspaceId={workspaceId} />
          </TabsContent>
          {/* The chat panel scrolls its own answer list and keeps the question box in view. */}
          <TabsContent value="chat" forceMount className={cn(panel, 'flex flex-col overflow-hidden')}>
            <WorkspaceChat workspace={workspace.data} onShowNotes={() => showTab('notes')} />
          </TabsContent>
          <TabsContent value="evidence" forceMount className={panel}>
            <EvidenceTab workspaceId={workspaceId} />
          </TabsContent>
          <TabsContent value="write" forceMount className={panel}>
            <ManuscriptList workspaceId={workspaceId} />
          </TabsContent>
          {/* SearchTab's HitTable virtualizes its own row list: it needs a real, bounded viewport to measure, so this
              panel and every step panel inside it pass a bounded height down (flex/overflow-hidden) instead of
              scrolling. Without that, HitTable grows to fit every row and renders all of them. */}
          <TabsContent value="review" forceMount className={cn(panel, 'flex flex-col overflow-hidden')}>
            <ReviewTab
              tab={tab}
              onTabChange={showTab}
              counts={{ ...stepCounts, tree: toSnowball }}
              panels={{
                search: <SearchTab workspaceId={workspaceId} runId={runId} onRunIdChange={setRunId} />,
                tree: <SnowballTreeTab workspaceId={workspaceId} />,
                acquisition: <ManualAcquisitionTab workspaceId={workspaceId} />,
                screening: <ScreeningTab workspaceId={workspaceId} runId={runId} />,
                reading: <ReadingQueueTab workspaceId={workspaceId} runId={runId} />,
                prisma: <PrismaTab workspaceId={workspaceId} runId={runId} />,
              }}
            />
          </TabsContent>
        </Tabs>
      )}
    </AppShell>
    </ReadOnlyContext.Provider>
  )
}
