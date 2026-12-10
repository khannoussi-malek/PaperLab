import { useState } from 'react'
import type { ReadingTally } from '@/entities'
import { useReadingTally } from '@/services/queries/readingTally'

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const quiz = (t: ReadingTally) =>
  t.questions + t.checked === 0
    ? 'No quiz yet.'
    : `Quiz: ${count(t.questions, 'question')} asked; ${count(t.checked, 'answer')} checked, ${t.checked_with_miss} with something missed or wrong.`

const highlights = (t: ReadingTally) =>
  t.marks === 0
    ? 'No highlights suggested yet.'
    : `Highlights: of ${t.marks} the AI suggested, you kept ${t.marks_kept} (${t.marks_recoloured} recoloured) and dropped ${t.marks_dropped}.`

const drafts = (t: ReadingTally) =>
  t.lines_offered === 0 ? 'No drafts yet.' : `Drafts: you dropped ${t.lines_dropped} of ${count(t.lines_offered, 'line')} offered.`

function Counts({ paperId }: { paperId: string }) {
  const { data, isPending, isError } = useReadingTally(paperId)
  if (isPending) return <p className="pt-2 text-sm text-muted-foreground">Counting…</p>
  if (isError || !data) return <p className="pt-2 text-sm text-destructive">Couldn't count this paper's checks. Close and open to try again.</p>
  return (
    <div className="flex flex-col gap-1 pt-2 text-sm">
      <p>{quiz(data)}</p>
      <p>{highlights(data)}</p>
      <p>{drafts(data)}</p>
      <p className="text-xs text-muted-foreground">Counted from what this paper keeps. Never sent anywhere.</p>
    </div>
  )
}

/** How the reader checked the AI on this paper: closed until asked, and fetched fresh each time it opens. */
export function ReadingTallySection({ paperId }: { paperId: string }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="rounded-xl border border-glass-border px-3 py-2" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-medium">How you checked the AI here</summary>
      {open && <Counts paperId={paperId} />}
    </details>
  )
}
