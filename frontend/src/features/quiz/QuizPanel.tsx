import type { ReactNode } from 'react'
import type { Paper, Section } from '@/entities'
import { Switch } from '@/components/ui/switch'
import { useGuidedReading } from '@/lib/guidedGate'
import { readingSections } from '@/lib/readingSections'
import { useQuiz, useSaveQuizNote, useSectionReads, useSetSectionRead } from '@/services/queries/quiz'
import { LoadError } from '@/components/ErrorAlert'
import { MoreFold } from '@/components/MoreFold'
import { quizEmptyText } from './quiz'
import { QuizPlanBox } from './QuizPlanBox'
import { QuizSection } from './QuizSection'

type Props = {
  paperId: string
  hasPdf: boolean
  paper: Paper | undefined
  /** The Lens tab's reader: its sections (the same query) and the jump to a chunk's passage. */
  reader: { sections: Section[] }
  onJumpToChunk: (chunkId: string) => void
  onAskYourOwn: (text: string) => void
  /** Opens the References tab, from the plan's reference pointers. */
  onShowReferences: () => void
  /** The closed fold's content (the Read tab's compare-with-your-papers and guide). */
  more?: ReactNode
  /** The pass's end: self check and Mark pass done. */
  footer?: ReactNode
}

/** The reader's Quiz tab (spec §3): the pass-2 plan, then every section but back matter, ticked as read, each with its questions. */
export function QuizPanel({ paperId, hasPdf, paper, reader, onJumpToChunk, onAskYourOwn, onShowReferences, more, footer }: Props) {
  const [guided, setGuided] = useGuidedReading()
  const quiz = useQuiz(paperId)
  const reads = useSectionReads(paperId)
  const setRead = useSetSectionRead(paperId)
  const save = useSaveQuizNote(paperId)
  const empty = quizEmptyText(paper, hasPdf, reader.sections)
  const read = new Set(reads.data ?? [])
  const roundsOf = (chunkId: string) => quiz.data?.sections.find((section) => section.chunk_id === chunkId)?.rounds ?? []
  return (
    <aside aria-label="Quiz" className="quiz-panel flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-3 pb-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Read a section in the PDF, then tick it. I'll ask you about it.</p>
        <label className="flex shrink-0 items-center gap-2 text-sm">
          Guided reading
          <Switch aria-label="Guided reading" checked={guided} onCheckedChange={setGuided} />
        </label>
      </div>
      <QuizPlanBox paperId={paperId} onAskYourOwn={onAskYourOwn} onShowReferences={onShowReferences} />
      {empty && <p className="text-sm text-muted-foreground">{empty}</p>}
      {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
      {!empty && quiz.error && <LoadError message={quiz.error.message} onRetry={() => void quiz.refetch()} />}
      {!empty && !quiz.error && (
        <ul aria-label="Quiz sections" className="flex flex-col gap-1">
          {readingSections(reader.sections).map((section) => (
            <QuizSection
              key={section.first_chunk_id}
              paperId={paperId}
              section={section}
              read={read.has(section.first_chunk_id)}
              rounds={roundsOf(section.first_chunk_id)}
              onToggleRead={(next) => setRead.mutate({ chunkId: section.first_chunk_id, read: next })}
              onJumpToChunk={onJumpToChunk}
              onAskYourOwn={onAskYourOwn}
              saving={save.isPending}
              onSave={() => save.mutate(section.first_chunk_id)}
            />
          ))}
        </ul>
      )}
      {more && <MoreFold label="More: compare with your papers, guide">{more}</MoreFold>}
      {footer}
    </aside>
  )
}
