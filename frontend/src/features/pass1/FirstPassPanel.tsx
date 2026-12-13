import { Sparkles } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { MarkCategory, Paper, PaperMark, Section } from '@/entities'
import { chosen } from '@/components/glass'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { LoadError } from '@/components/ErrorAlert'
import { MoreFold } from '@/components/MoreFold'
import { usePatchMark, usePaperMarks } from '@/services/queries/marks'
import { PaperMarkRow } from './PaperMarkRow'
import { MARK_SET, markColor } from './markSet'
import { useMarksLayer } from './marksLayer'
import { usePaperMarksRun } from './usePaperMarksRun'
import { BackgroundSection } from './BackgroundSection'
import { PlanSection } from './PlanSection'
import { FiveCsDraftSection } from './FiveCsDraftSection'
import { NuggetTouchesSection } from './NuggetTouchesSection'
import { canMark, filterMarks, focusRow, groupBySection, nextToCheck, pass1EmptyState, toCheckCount, type MarkFilter } from './pass1'

export type FocusRequest = { id: string; nonce: number }

type Props = {
  paperId: string
  paper: Paper | undefined
  /** The reader's sections: the group titles, in reading order. */
  sections: Section[]
  /** A mark whose PDF underline was clicked: its row is focused once the tab is shown, once per request. */
  focusRequest: FocusRequest | null
  /** Whether the First pass tab is the one shown (a hidden row can't take focus). */
  active: boolean
  onJump: (mark: PaperMark) => void
  /** Opens the References tab, from a concept's or a question's reference pointer. */
  onShowReferences: () => void
  /** Ends the fold, after the panel's own extras (the Read tab adds the section briefs and the guide). */
  more?: ReactNode
  /** The pass's end: self check, Mark pass done, decision. */
  footer?: ReactNode
}

const FILTERS: { key: MarkFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'check', label: 'To check' },
  { key: 'kept', label: 'Kept' },
]
const CUT_NOTE = 'This section is long; marks cover its first part.'

/** The reader's First pass tab (spec §2.5): the paper's marks to keep or drop, grouped by section, with the PDF layer switch. */
export function FirstPassPanel({ paperId, paper, sections, focusRequest, active, onJump, onShowReferences, more, footer }: Props) {
  const marks = usePaperMarks(paperId)
  const patch = usePatchMark(paperId)
  const run = usePaperMarksRun(paperId)
  const [layerOn, setLayerOn] = useMarksLayer()
  const [filter, setFilter] = useState<MarkFilter>('all')
  // A mark opened from the PDF shows every mark, so a filter can't hide its row (state adjusted during render, not in an effect).
  const [shownNonce, setShownNonce] = useState(0)
  if (focusRequest && focusRequest.nonce !== shownNonce) {
    setShownNonce(focusRequest.nonce)
    setFilter('all')
  }
  const listRef = useRef<HTMLDivElement>(null)
  const all = marks.data?.marks ?? []
  const empty = pass1EmptyState(paper, all.length)
  const groups = groupBySection(filterMarks(all, filter), sections, marks.data?.sections ?? [])

  const focused = useRef(0) // the last request's nonce already focused
  useEffect(() => {
    if (!active || !focusRequest || focusRequest.nonce === focused.current) return
    focused.current = focusRequest.nonce
    focusRow(listRef.current, focusRequest.id)
  }, [focusRequest, active])

  /** One decision on one mark. From the keyboard, focus moves on to the next mark still to check, or stays on the list. */
  function decide(mark: PaperMark, body: { state?: 'kept' | 'dropped'; category?: MarkCategory }, fromKeyboard: boolean) {
    const next = nextToCheck(all, mark.id)
    patch.mutate({ markId: mark.id, body })
    if (!fromKeyboard) return
    if (next) focusRow(listRef.current, next)
    else listRef.current?.focus()
  }

  return (
    <aside aria-label="First pass" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-3 pb-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Marks · {toCheckCount(all)} to check · {all.filter((m) => m.state === 'kept').length} kept
        </p>
        <Button size="sm" variant="outline" disabled={run.status === 'running' || !canMark(paper)} onClick={() => void run.start()}>
          <Sparkles aria-hidden />
          {all.length > 0 ? 'Mark again' : 'Mark this paper'}
        </Button>
      </div>
      <label className="flex items-center justify-between gap-2 text-sm">
        Show marks on the PDF
        <Switch aria-label="Show marks on the PDF" checked={layerOn} onCheckedChange={setLayerOn} />
      </label>
      <div className="grid w-fit grid-cols-2 gap-x-6 gap-y-1 text-xs text-muted-foreground">
        {MARK_SET.map((entry) => (
          <span key={entry.key} className="flex items-center gap-1">
            {/* dashed, like a suggested mark's underline on the PDF */}
            <span aria-hidden className="inline-block w-4 border-b-2 border-dashed" style={{ borderColor: markColor(entry.key) }} />
            {entry.label}
          </span>
        ))}
      </div>
      {run.status === 'running' && (
        <div role="status" className="flex items-center justify-between gap-2 text-sm">
          <span>{run.progress ? `Marking section ${run.progress.done} of ${run.progress.total}…` : 'Marking…'}</span>
          <Button size="sm" variant="outline" onClick={run.stop}>
            Stop
          </Button>
        </div>
      )}
      {run.status === 'confirm' && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>This paper&apos;s sections go to {run.host}. Mark them?</span>
          <div className="flex gap-1">
            <Button size="sm" onClick={() => void run.confirm()}>
              Send and mark
            </Button>
            <Button size="sm" variant="ghost" onClick={run.stop}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {run.status === 'error' && run.problem && <p role="alert" className="text-sm text-destructive">{run.problem}</p>}
      {empty && <p className="text-sm text-muted-foreground">{empty}</p>}
      {marks.error && <LoadError message={marks.error.message} onRetry={() => void marks.refetch()} />}
      {!empty && all.length > 0 && (
        <div role="group" aria-label="Filter" className="flex gap-1">
          {FILTERS.map((option) => (
            <Button key={option.key} size="sm" variant="ghost" className={chosen} aria-pressed={filter === option.key} onClick={() => setFilter(option.key)}>
              {option.label}
            </Button>
          ))}
        </div>
      )}
      <div ref={listRef} aria-label="Marks" tabIndex={-1} className="flex flex-col gap-4 outline-none">
        {groups.map((group) => (
          <section key={group.key} aria-label={group.title} className="flex flex-col gap-1">
            <h3 className="text-sm font-medium">{group.title}</h3>
            {group.cut && <p className="text-xs text-muted-foreground">{CUT_NOTE}</p>}
            <ul className="flex flex-col gap-2">
              {group.marks.map((mark) => (
                <PaperMarkRow
                  key={mark.id}
                  mark={mark}
                  onKeep={() => decide(mark, { state: 'kept' }, false)}
                  onDrop={() => decide(mark, { state: 'dropped' }, false)}
                  onRecolour={(category) => decide(mark, { category }, false)}
                  onJump={() => onJump(mark)}
                  onKey={(key) =>
                    decide(mark, key === 'keep' ? { state: 'kept' } : key === 'drop' ? { state: 'dropped' } : { category: key }, true)
                  }
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {/* In the order the pass uses them: background, context, the five Cs, then the plan for the next pass. */}
      <MoreFold label="More: background, five Cs draft, plan, sections">
        <h2 className="text-sm font-semibold">What this paper assumes</h2>
        <BackgroundSection paperId={paperId} paper={paper} onShowReferences={onShowReferences} />
        <NuggetTouchesSection paperId={paperId} />
        <h2 className="pt-2 text-sm font-semibold">Five Cs draft</h2>
        <FiveCsDraftSection paperId={paperId} paper={paper} onJump={onJump} />
        <h2 className="pt-2 text-sm font-semibold">Your plan for pass 2</h2>
        <PlanSection paperId={paperId} onShowReferences={onShowReferences} />
        {more}
      </MoreFold>
      {footer}
    </aside>
  )
}
