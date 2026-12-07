import { useState } from 'react'
import type { QuizRound as Round, Section } from '@/entities'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { canSaveNote, ownQuestionPrefill, sectionTitle } from './quiz'
import { QuizRound } from './QuizRound'
import { useQuizStream } from './useQuizStream'

type Props = {
  paperId: string
  section: Section
  read: boolean
  rounds: Round[]
  onToggleRead: (read: boolean) => void
  onJumpToChunk: (chunkId: string) => void
  onAskYourOwn: (text: string) => void
  saving: boolean
  onSave: () => void
}

const QUESTION_PREFIX = /^Question:\s*/

/** One section row: its tick, its page, and, once ticked, its rounds and the actions. Done only collapses it here. */
export function QuizSection({ paperId, section, read, rounds, onToggleRead, onJumpToChunk, onAskYourOwn, saving, onSave }: Props) {
  const { stream, ask, answer, retry, confirm, cancelConfirm } = useQuizStream(paperId)
  const [open, setOpen] = useState(true)
  const [checking, setChecking] = useState<string | null>(null)
  const title = sectionTitle(section)
  const busy = stream.status === 'streaming'
  const streamingQuestion = stream.status === 'streaming' && checking === null
  const lines = stream.lines.map((line) => line.replace(QUESTION_PREFIX, ''))
  const askNext = () => {
    setChecking(null)
    void ask(section.first_chunk_id)
  }
  return (
    <li className="flex flex-col gap-1.5 rounded-lg px-1 py-1.5">
      <div className="flex items-center gap-2 text-sm">
        <label className="flex flex-1 items-center gap-2">
        <input type="checkbox" aria-label={`Read ${title}`} checked={read} onChange={(e) => onToggleRead(e.target.checked)} />
        <span className="flex-1 font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">p.{section.page}</span>
        </label>
        <Button variant="link" size="sm" type="button" className="h-auto p-0 text-xs" aria-label={`Go to page ${section.page}`} onClick={() => onJumpToChunk(section.first_chunk_id)}>
          Go
        </Button>
      </div>
      {!read && <p className="pl-6 text-xs text-muted-foreground">Read it in the PDF, then tick it.</p>}
      {read && !open && (
        <div className="pl-6">
          <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setOpen(true)}>Open</Button>
        </div>
      )}
      {read && open && (
        <div className="flex flex-col gap-2 pl-6">
          {rounds.length > 0 && <p className="text-xs text-muted-foreground">{rounds.length} asked</p>}
          {rounds.map((round, index) => (
            <QuizRound
              key={round.id}
              round={round}
              index={index}
              busy={busy}
              // Only while streaming: once done, the refetched round shows the kept lines itself.
              pending={busy && checking === round.id ? lines : []}
              onCheck={(text) => {
                setChecking(round.id)
                void answer(round.id, text)
              }}
              onRetry={() => {
                setChecking(round.id)
                void retry(round.id)
              }}
              onJumpToChunk={onJumpToChunk}
            />
          ))}
          {streamingQuestion && lines.length > 0 && <p className="text-muted-foreground">{lines.join(' ')}</p>}
          {stream.status === 'confirm' && (
            <Alert>
              <AlertDescription className="flex flex-col gap-2">
                <span>This question is asked by a model at {stream.host}. Send the section to it?</span>
                <span className="flex gap-2">
                  <Button size="sm" onClick={() => void confirm()}>Send</Button>
                  <Button size="sm" variant="outline" onClick={cancelConfirm}>Cancel</Button>
                </span>
              </AlertDescription>
            </Alert>
          )}
          {stream.status === 'error' && stream.problem && (
            <Alert variant="destructive">
              <AlertDescription>{stream.problem.message}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={askNext}>
              {rounds.length > 0 ? 'Next question' : 'Quiz me'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Done with this section</Button>
            <Button size="sm" variant="ghost" onClick={() => onAskYourOwn(ownQuestionPrefill(title))}>Ask your own ↗</Button>
            <Button size="sm" variant="ghost" disabled={saving || !canSaveNote(rounds)} onClick={onSave}>Save Q&A to notes</Button>
          </div>
        </div>
      )}
    </li>
  )
}
