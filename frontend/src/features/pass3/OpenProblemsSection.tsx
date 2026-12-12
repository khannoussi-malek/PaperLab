import { Sparkles } from 'lucide-react'
import { useRef } from 'react'
import type { Paper, ProblemLine } from '@/entities'
import { Button } from '@/components/ui/button'
import { useDropProblem, useKeepProblem, useOpenProblems } from '@/services/queries/openProblems'
import { useOpenProblemsRun } from './useOpenProblemsRun'

type Props = {
  paperId: string
  paper: Paper | undefined
}

const HELP =
  'Questions this paper leaves open, from your nuggets, assumptions, rebuild check and contradicting links. Keep the ones worth following up.'
const NOTHING_LEFT = 'No new open problems in this draft. Draft again after you keep more.'
const KEEP_FAILED = "The open problem couldn't be kept. Try again."
const DROP_FAILED = "The open problem couldn't be dropped. Try again."

/** "Open problems": AI-drafted questions the paper leaves open, each kept as a Future work note after its inputs are read. */
export function OpenProblemsSection({ paperId, paper }: Props) {
  const draft = useOpenProblems(paperId)
  const keep = useKeepProblem(paperId)
  const drop = useDropProblem(paperId)
  const run = useOpenProblemsRun(paperId)
  const current = draft.data ?? null
  const shown = current ? current.lines.filter((line) => line.state !== 'dropped') : []
  const offered = shown.filter((line) => line.state === 'offered')
  const failed = keep.error ? KEEP_FAILED : drop.error ? DROP_FAILED : null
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
    <section aria-labelledby="open-problems-heading" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 id="open-problems-heading" ref={heading} tabIndex={-1} className="text-sm font-semibold outline-none">Open problems</h3>
        <Button size="sm" variant="outline" disabled={run.status === 'running' || paper?.status !== 'ready'} onClick={() => void run.start()}>
          <Sparkles aria-hidden />
          {current ? 'Draft again' : 'Draft open problems'}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{HELP}</p>
      {run.status === 'running' && (
        <div role="status" className="flex items-center justify-between gap-2 text-sm">
          <span>Drafting…</span>
          <Button size="sm" variant="outline" onClick={run.stop}>Stop</Button>
        </div>
      )}
      {run.status === 'confirm' && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>Your nuggets, marks and checks go to {run.host}. Draft open problems?</span>
          <div className="flex gap-1">
            <Button size="sm" onClick={() => void run.confirm()}>Send and draft</Button>
            <Button size="sm" variant="ghost" onClick={run.stop}>Cancel</Button>
          </div>
        </div>
      )}
      {run.status === 'error' && run.problem && <p role="alert" className="text-sm text-destructive">{run.problem}</p>}
      {current && (
        <>
          {offered.length === 0 && <p className="text-sm text-muted-foreground">{NOTHING_LEFT}</p>}
          <ul className="flex flex-col gap-3">
            {shown.map((line) => (
              <ProblemRow
                key={line.index}
                line={line}
                busy={keep.isPending || drop.isPending}
                onKeep={() => onKeep(line.index)}
                onDrop={() => onDrop(line.index)}
              />
            ))}
          </ul>
          {failed && <p role="alert" className="text-sm text-destructive">{failed}</p>}
        </>
      )}
    </section>
  )
}

type RowProps = {
  line: ProblemLine
  busy: boolean
  onKeep: () => void
  onDrop: () => void
}

/** One drafted open problem: the question, each input it rests on, then Keep / Drop (or "Kept as a note"). */
function ProblemRow({ line, busy, onKeep, onDrop }: RowProps) {
  return (
    <li className="flex flex-col gap-1 text-sm">
      <span>{line.text}</span>
      {line.cites.map((cite) => (
        <div key={cite.tag} className="flex items-start gap-1">
          <span className="text-xs text-muted-foreground">[{cite.tag}]</span>
          <blockquote className="border-l-2 pl-2 text-muted-foreground">{cite.text}</blockquote>
        </div>
      ))}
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
