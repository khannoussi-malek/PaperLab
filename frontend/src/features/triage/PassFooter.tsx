import { Check } from 'lucide-react'
import { useState } from 'react'
import type { Paper } from '@/entities'
import { TRIAGES, type Pass, type Triage } from '@/entities/passes'
import { useSetReading } from '@/services/queries'
import { Button } from '@/components/ui/button'
import { chosen as chosenStyle } from '@/components/glass'
import { cn } from '@/lib/utils'
import { ErrorAlert } from '@/components/ErrorAlert'
import { MoreFold } from '@/components/MoreFold'
import { ExitTestRow } from '@/features/checks/ExitTestRow'
import { ReadingHistory } from './ReadingHistory'

type Props = {
  paper: Paper
  pass: Pass
  /** Opens the Notes tab's composer on this kind of note (the pass's self check). */
  onWriteNote: (kind: Pass['noteKind']) => void
  onOpenNote: (noteId: string) => void
}

/** The end of one pass in the Read tab (D118, D167): its self check (pass 3 starts with its own instead), for pass 1 the
 * decision, then "Mark pass n done". Only the reader's own clicks set either field. */
export function PassFooter({ paper, pass, onWriteNote, onOpenNote }: Props) {
  const setReading = useSetReading()
  const [historyOpen, setHistoryOpen] = useState(false)
  const n = pass.pass
  const set = (changes: { reading_pass: number } | { triage: Triage | null }) => setReading.mutate({ paperId: paper.id, changes })
  return (
    <section aria-label={`Finish pass ${n}`} className="flex flex-col gap-2 border-t border-glass-border pt-3">
      {n !== 3 && <ExitTestRow paperId={paper.id} pass={pass} onWrite={onWriteNote} onOpen={onOpenNote} />}
      {n === 1 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Read it further?</span>
          {/* A segmented choice: outlined buttons, the chosen one filled and ticked, so it never rests on colour. */}
          <div role="group" aria-label="Decision" className="flex">
            {TRIAGES.map((option, i) => {
              const chosen = paper.triage === option.value
              return (
                <Button
                  key={option.value}
                  variant="outline"
                  size="sm"
                  aria-pressed={chosen}
                  className={cn(chosenStyle, i > 0 && '-ml-px', i === 0 ? 'rounded-r-none' : i === TRIAGES.length - 1 ? 'rounded-l-none' : 'rounded-none')}
                  disabled={setReading.isPending}
                  onClick={() => set({ triage: chosen ? null : option.value })}
                >
                  {chosen && <Check aria-hidden />}
                  {option.label}
                </Button>
              )
            })}
          </div>
        </div>
      )}
      {paper.reading_pass >= n ? (
        <div className="flex items-center gap-2 text-sm">
          <span>Pass {n} done ✓</span>
          {paper.reading_pass === n && (
            <Button variant="ghost" size="sm" disabled={setReading.isPending} onClick={() => set({ reading_pass: n - 1 })}>
              Undo
            </Button>
          )}
        </div>
      ) : (
        <Button size="sm" className="self-start" disabled={setReading.isPending} onClick={() => set({ reading_pass: n })}>
          Mark pass {n} done
        </Button>
      )}
      {setReading.isError && <ErrorAlert message={setReading.error.message} />}
      <MoreFold label="History" onOpen={() => setHistoryOpen(true)}>
        <ReadingHistory paperId={paper.id} enabled={historyOpen} />
      </MoreFold>
      <p className="text-xs text-muted-foreground">Only you set this. PaperLab never marks a pass for you.</p>
    </section>
  )
}
