import { useState } from 'react'
import { usePaperTags, useTags, useUploadPapers, useWorkspacePapers } from '@/services/queries'
import { Button } from '@/components/ui/button'
import { ErrorAlert, LoadError } from '@/components/ErrorAlert'
import { PaperList } from '@/features/library/PaperList'
import { ViewSwitch, usePaperView } from '@/features/library/ViewSwitch'
import type { TagMatch } from '@/router/route'
import { AddPapersDialog } from './AddPapersDialog'
import { AddPapersMenu } from './AddPapersMenu'
import { ExportSelectedMenu } from './ExportSelectedMenu'
import { TagFilterMenu } from './TagFilterMenu'
import { TagPicker } from './TagPicker'
import { useReadOnlyWorkspace } from './readOnlyContext'
import { emptyCard, TabSkeleton } from './TabStates'
import { TagSidebar } from './TagSidebar'
import { filterByTags, toggled } from './tagFilter'

/** The Papers tab: the library's rows for this workspace's papers, plus adding from the library or by upload. */
export function WorkspacePapers({
  workspaceId,
  tags,
  match,
  onTagsChange,
}: {
  workspaceId: string
  tags: string[]
  match: TagMatch
  onTagsChange: (tags: string[], match: TagMatch) => void
}) {
  const papers = useWorkspacePapers(workspaceId)
  const readOnly = useReadOnlyWorkspace()
  const tagList = useTags(workspaceId)
  const paperTags = usePaperTags(workspaceId)
  const tagMap = paperTags.data ?? {}
  const upload = useUploadPapers(workspaceId)
  const [adding, setAdding] = useState(false)
  const [view, setView, exitTriage] = usePaperView('paperlab-workspace-papers-view', `workspace:${workspaceId}`)
  const [visible, setVisible] = useState<string[] | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())

  const all = papers.data
  // Until both tag queries have answered the list is unfiltered: an empty map would otherwise empty it.
  const list = all && (tagList.data && paperTags.data ? filterByTags(all, tagMap, tags, match, tagList.data.map((t) => t.name)) : all)
  // Only papers still on screen stay selected: the tag filter and the list's own search both can hide some.
  const selectedIds = (list ?? []).filter((p) => picked.has(p.id) && (visible?.includes(p.id) ?? true)).map((p) => p.id)
  const toggle = (id: string) => setPicked((prev) => new Set(prev.has(id) ? [...prev].filter((x) => x !== id) : [...prev, id]))
  const filterProps = { workspaceId, selected: tags, match, onChange: onTagsChange }
  return (
    <div className="flex flex-col gap-4 py-2">
      {/* An empty card around the menu, then its toolbar: one element, so a window the menu opened stays open when the
          first paper arrives. The tab's intro line already says how to add papers. */}
      <div className={all?.length === 0 ? emptyCard : 'flex flex-wrap items-center gap-2'}>
        {all?.length === 0 && <h2 className="text-base font-medium">No papers yet</h2>}
        <AddPapersMenu
          workspaceId={workspaceId}
          isPending={upload.isPending}
          onUpload={(files) => upload.mutate(files)}
          onAddFromLibrary={() => setAdding(true)}
          readOnly={readOnly}
        />
      </div>

      {upload.error && <ErrorAlert message={upload.error.message} />}

      {list === undefined ? (
        papers.isError ? (
          <LoadError message={papers.error.message} onRetry={() => void papers.refetch()} />
        ) : (
          <TabSkeleton label="Loading papers" failureCount={papers.failureCount} />
        )
      ) : all?.length === 0 ? null : (
        <div className="flex items-start gap-6">
          <TagSidebar {...filterProps} />
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <TagFilterMenu {...filterProps} />
              <ViewSwitch view={view} onChange={setView} papers={all} />
            </div>
            {view === 'list' && selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span role="status" className="text-sm">{selectedIds.length} selected</span>
                <TagPicker workspaceId={workspaceId} mode="add" paperIds={selectedIds} onDone={() => setPicked(new Set())} />
                <TagPicker workspaceId={workspaceId} mode="remove" paperIds={selectedIds} onDone={() => setPicked(new Set())} />
                <ExportSelectedMenu workspaceId={workspaceId} paperIds={selectedIds} />
                <Button variant="ghost" size="sm" onClick={() => setPicked(new Set())}>Clear</Button>
              </div>
            )}
            <PaperList
              selection={view === 'list' ? { selected: new Set(selectedIds), onToggle: toggle } : undefined}
              view={view}
              triage={{ scope: `workspace:${workspaceId}`, sourceLabel: 'this workspace', libraryPapers: all, onExit: exitTriage, onShowKept: () => setView('list') }}
              papers={list}
              onVisibleChange={setVisible}
              workspaceId={workspaceId}
              tagsByPaper={tagMap}
              activeTags={tags}
              emptyMessage={`No papers carry ${match === 'all' ? 'all of' : 'any of'} those tags.`}
              onTagClick={(name) => !tags.includes(name) && onTagsChange(toggled(tags, name), match)}
            />
          </div>
        </div>
      )}

      <AddPapersDialog workspaceId={workspaceId} open={adding} onOpenChange={setAdding} />
    </div>
  )
}
