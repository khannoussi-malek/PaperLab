import { useState } from 'react'
import type { QuizLine, QuizRound as Round } from '@/entities'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cutLabel, roundState, stepLabel } from './quiz'

type Props = {
  round: Round
  index: number
  /** The stream's raw lines while this round is being checked; empty otherwise. */
  pending: string[]
  busy: boolean
  onCheck: (text: string) => void
  onRetry: () => void
  onJumpToChunk: (chunkId: string) => void
}

const ANSWER_LIMIT = 2_000 // the server's limit

const VERDICT: Record<QuizLine['verdict'], string> = { got: '✓ Got', missed: '✗ Missed', wrong: '✗ Wrong' }

/** One question on a ticked section: the reader's answer, the kept check lines, and the Check box while it is open. */
export function QuizRound({ round, index, pending, busy, onCheck, onRetry, onJumpToChunk }: Props) {
  const [draft, setDraft] = useState('')
  const state = roundState(round)
  const cut = cutLabel(round)
  return (
    <div className="flex flex-col gap-1.5 border-t border-glass-border pt-2 text-sm">
      <p className="text-xs text-muted-foreground">Q{index + 1} · {stepLabel(round.step)}{state === 'skipped' ? ' · skipped' : ''}</p>
      <p>{round.question}</p>
      {round.answer !== null && <p className="text-muted-foreground">You: {round.answer}</p>}
      {round.check?.lines.map((line, i) => (
        <div key={i} className="flex flex-col gap-0.5">
          <span>{VERDICT[line.verdict]}: {line.text}</span>
          {line.quote !== null && (
            <span className="flex items-center gap-2 pl-4 text-xs text-muted-foreground">
              <span>&ldquo;{line.quote}&rdquo;</span>
              {line.page !== null &&
                (line.chunk_id !== null ? (
                  <Button variant="link" size="sm" className="h-auto p-0 text-xs" aria-label={`Go to page ${line.page}`} onClick={() => onJumpToChunk(line.chunk_id!)}>
                    p.{line.page} ↗
                  </Button>
                ) : (
                  <span>p.{line.page}</span>
                ))}
            </span>
          )}
        </div>
      ))}
      {pending.length > 0 && <div className="text-muted-foreground">{pending.map((text, i) => <p key={i}>{text}</p>)}</div>}
      {state === 'open' && (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            if (draft.trim() !== '') onCheck(draft)
          }}
        >
          <Textarea aria-label="Your answer" placeholder="your answer…" maxLength={ANSWER_LIMIT} value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} />
          <Button type="submit" size="sm" variant="outline" className="self-end" disabled={busy || draft.trim() === ''}>Check</Button>
        </form>
      )}
      {state === 'checking-failed' && (
        <Button variant="outline" size="sm" className="self-start" disabled={busy} onClick={onRetry}>Check again</Button>
      )}
      {cut && <p className="text-xs text-muted-foreground">{cut}</p>}
    </div>
  )
}
