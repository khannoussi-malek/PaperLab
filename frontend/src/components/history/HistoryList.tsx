import { useState } from 'react'
import { LoadError } from '@/components/ErrorAlert'
import { LoadingState } from '@/components/LoadingState'
import { Button } from '@/components/ui/button'
import type { HistoryItem } from '@/entities/history'
import { cn } from '@/lib/utils'
import { historyLine } from './historyText'

/** Longer than this, or more than three lines, a note's words get a button to read them all. */
const CLAMP_CHARS = 200
const SHOWN_FIRST = 20

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

/** A note's words as plain text (React escapes them): three lines, and the rest behind a button. */
function NoteWords({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const long = text.length > CLAMP_CHARS || text.split('\n').length > 3
  return (
    <div className="grid gap-1">
      <p className={cn('whitespace-pre-line wrap-anywhere', !open && 'line-clamp-3')}>{text}</p>
      {long && (
        <Button type="button" variant="ghost" size="xs" className="h-auto self-start p-0 text-xs" onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show full note'}
        </Button>
      )}
    </div>
  )
}

function HistoryRow({ item }: { item: HistoryItem }) {
  const isNote = item.kind.startsWith('note.') && item.kind !== 'note.deleted'
  const erased = isNote && item.text === null
  const decision = item.kind.startsWith('decision.')
  return (
    <li className="grid gap-1 sm:grid-cols-[7rem_1fr] sm:gap-3">
      {item.at ? (
        <time dateTime={item.at} title={new Date(item.at).toLocaleString()} className="text-xs text-muted-foreground">
          {day(item.at)}
        </time>
      ) : (
        <span aria-hidden="true" />
      )}
      <div className="grid min-w-0 gap-1">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span>{historyLine(item)}</span>
          {erased && <span className="text-muted-foreground"> (text erased)</span>}
          {decision && item.workspace && <span className="text-xs text-muted-foreground">{item.workspace}</span>}
        </p>
        {item.note && <blockquote className="border-l-2 border-glass-border pl-2 whitespace-pre-line wrap-anywhere">{item.note}</blockquote>}
        {isNote && item.text !== null && <NoteWords text={item.text} />}
      </div>
    </li>
  )
}

type Props = { items: HistoryItem[]; loading?: boolean; error?: boolean; onRetry?: () => void }

/** A paper's or a result's history, newest first; what came before history was kept sits under its own heading.
 * The list is a labelled region, so each place that shows it can name it "History". */
export function HistoryList({ items, loading = false, error = false, onRetry }: Props) {
  const [all, setAll] = useState(false)
  const body = (() => {
    if (loading) return <LoadingState label="Loading history…" />
    if (error) return <LoadError message="Could not load the history." onRetry={onRetry ?? (() => {})} />
    if (items.length === 0) return <p className="text-muted-foreground">Nothing recorded yet.</p>
    const kept = items.filter((item) => !item.before_history)
    const before = items.filter((item) => item.before_history)
    const shown = all ? items.length : SHOWN_FIRST
    const visibleKept = kept.slice(0, shown)
    const visibleBefore = before.slice(0, Math.max(0, shown - visibleKept.length))
    return (
      <>
        <ol className="grid gap-3">{visibleKept.map((item) => <HistoryRow key={item.id} item={item} />)}</ol>
        {visibleBefore.length > 0 && (
          <div className="grid gap-2">
            <h4 className="text-xs font-medium text-muted-foreground">Before history was kept</h4>
            <ol className="grid gap-3">{visibleBefore.map((item) => <HistoryRow key={item.id} item={item} />)}</ol>
          </div>
        )}
        {!all && items.length > SHOWN_FIRST && (
          <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setAll(true)}>
            Show all ({items.length})
          </Button>
        )}
      </>
    )
  })()
  return <section aria-label="History" className="grid gap-3 text-sm text-muted-foreground">{body}</section>
}
