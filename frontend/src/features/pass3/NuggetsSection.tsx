import { Sparkles } from 'lucide-react'
import { useRef } from 'react'
import type { NuggetLine, Paper, PaperMark } from '@/entities'
import { Button } from '@/components/ui/button'
import { isConflict } from '@/services/api'
import { usePaperMarks } from '@/services/queries/marks'
import { useDropNugget, useKeepNugget, useNuggets } from '@/services/queries/nuggets'
import { canMark } from '@/entities/passes'
import { useNuggetsRun } from './useNuggetsRun'

type Props = {
  paperId: string
  paper: Paper | undefined
  /** Jumps to a cited mark in the PDF. */
  onJump: (mark: PaperMark) => void
  /** Opens a note of kind Nugget, to type or dictate. */
  onWrite: () => void
}

const MIN_KEPT = 3
const TYPE_WORD: Record<NuggetLine['type'], string> = { claim: 'Claim', method: 'Method', idea: 'Idea' }
const HELP = 'A claim, method or idea from this paper, in your own words. Write one, by typing or saying it, or keep a suggestion.'
const TOO_FEW = 'Keep 3 marks in First pass to get suggestions.'
const STALE_LINE = 'Some marks this draft rests on have changed. Suggest again.'
const NOTHING_LEFT = 'No new nuggets in this draft. Keep more marks, or suggest again.'
const KEEP_FAILED = "The nugget couldn't be kept. Try again."
const DROP_FAILED = "The nugget couldn't be dropped. Try again."

/** "Nuggets": AI suggestions from the reader's kept marks, each kept or dropped on its own after its quote is read. */
export function NuggetsSection({ paperId, paper, onJump, onWrite }: Props) {
  const marks = usePaperMarks(paperId)
  const draft = useNuggets(paperId)
  const keep = useKeepNugget(paperId)
  const drop = useDropNugget(paperId)
  const run = useNuggetsRun(paperId)
  const current = draft.data ?? null
  const kept = (marks.data?.marks ?? []).filter((mark) => mark.state === 'kept')
  const byId = new Map((marks.data?.marks ?? []).map((mark) => [mark.id, mark]))
  const shown = current ? current.lines.filter((line) => line.state !== 'dropped') : []
  const offered = shown.filter((line) => line.state === 'offered')
  const staleKeep = isConflict(keep.error, 'draft_stale')
  const stale = !!current && (current.stale || staleKeep)
  const failed = keep.error && !staleKeep ? KEEP_FAILED : drop.error ? DROP_FAILED : null
  // a kept or dropped row loses its buttons, so focus lands on the heading once the action succeeds
  const heading = useRef<HTMLHeadingElement>(null)
  const focusHeading = { onSuccess: () => heading.current?.focus() }
  // only the newest action's failure shows: starting one clears the other's
  const onKeep = (index: number) => {
    if (!current) return
    drop.reset()
    keep.mutate({ outputId: current.output_id, index }, focusHeading)
  }
  const onDrop = (index: number) => {
    if (!current) return
    keep.reset()
    drop.mutate({ outputId: current.output_id, index }, focusHeading)
  }

  return (
    <section aria-labelledby="nuggets-heading" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 id="nuggets-heading" ref={heading} tabIndex={-1} className="text-sm font-semibold outline-none">Nuggets</h3>
        <div className="flex gap-1">
          <Button size="sm" variant="outline" onClick={onWrite}>Write a nugget</Button>
          {/* No button it couldn't run: under 3 kept marks the line below says how to get one. */}
          {(current || kept.length >= MIN_KEPT) && (
            <Button size="sm" variant="outline" disabled={run.status === 'running' || !canMark(paper) || kept.length < MIN_KEPT} onClick={() => void run.start()}>
              <Sparkles aria-hidden />
              {current ? 'Suggest again' : 'Suggest nuggets'}
            </Button>
          )}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{HELP}</p>
      {marks.data && kept.length < MIN_KEPT && <p className="text-sm text-muted-foreground">{TOO_FEW}</p>}
      {run.status === 'running' && (
        <div role="status" className="flex items-center justify-between gap-2 text-sm">
          <span>Suggesting…</span>
          <Button size="sm" variant="outline" onClick={run.stop}>Stop</Button>
        </div>
      )}
      {run.status === 'confirm' && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>Your kept marks go to {run.host}. Suggest nuggets?</span>
          <div className="flex gap-1">
            <Button size="sm" onClick={() => void run.confirm()}>Send and suggest</Button>
            <Button size="sm" variant="ghost" onClick={run.stop}>Cancel</Button>
          </div>
        </div>
      )}
      {run.status === 'error' && run.problem && <p role="alert" className="text-sm text-destructive">{run.problem}</p>}
      {current && (
        <>
          <p className="text-sm text-muted-foreground">AI, from {current.n_marks} marks you kept</p>
          {offered.length === 0 && <p className="text-sm text-muted-foreground">{NOTHING_LEFT}</p>}
          <ul className="flex flex-col gap-3">
            {shown.map((line) => (
              <NuggetRow
                key={line.index}
                line={line}
                byId={byId}
                busy={keep.isPending || drop.isPending}
                onKeep={() => onKeep(line.index)}
                onDrop={() => onDrop(line.index)}
                onJump={onJump}
              />
            ))}
          </ul>
          {stale && <p role="alert" className="text-sm text-destructive">{STALE_LINE}</p>}
          {failed && <p role="alert" className="text-sm text-destructive">{failed}</p>}
        </>
      )}
    </section>
  )
}

type RowProps = {
  line: NuggetLine
  byId: Map<string, PaperMark>
  busy: boolean
  onKeep: () => void
  onDrop: () => void
  onJump: (mark: PaperMark) => void
}

/** One suggested nugget: its type and text, each cited mark's quote, then Keep / Drop (or "Kept as a note"). */
function NuggetRow({ line, byId, busy, onKeep, onDrop, onJump }: RowProps) {
  return (
    <li className="flex flex-col gap-1 text-sm">
      <div className="flex items-baseline gap-2">
        <span className="font-medium">{TYPE_WORD[line.type]}</span>
        <span>{line.text}</span>
      </div>
      {line.marks.map((cited) => {
        // the quote comes from the draft, so it shows even before the marks load; the jump needs the loaded mark
        const mark = cited.kept ? byId.get(cited.id) : undefined
        return (
          <div key={cited.id} className="flex items-start gap-1">
            <Button size="sm" variant="ghost" aria-label={`[M${cited.k}] Show mark`} disabled={!mark} onClick={() => mark && onJump(mark)}>
              [M{cited.k}]
            </Button>
            <blockquote className="border-l-2 pl-2 text-muted-foreground">
              {cited.quote}
              {!cited.kept && <span className="ml-1 text-xs">(no longer kept)</span>}
            </blockquote>
          </div>
        )
      })}
      {line.state === 'kept' ? (
        <p className="text-muted-foreground">Kept as a note</p>
      ) : (
        <div className="flex gap-1">
          <Button size="sm" variant="outline" disabled={busy} aria-label={`Keep: ${line.text}`} onClick={onKeep}>Keep</Button>
          <Button size="sm" variant="outline" disabled={busy} aria-label={`Drop: ${line.text}`} onClick={onDrop}>Drop</Button>
        </div>
      )}
    </li>
  )
}
