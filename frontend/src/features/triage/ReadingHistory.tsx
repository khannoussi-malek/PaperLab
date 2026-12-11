import { useTriageEvents } from '@/services/queries'
import { ErrorAlert } from '@/components/ErrorAlert'
import { describeEvent } from '@/features/triage/historyText'

/** Every change to a paper's reading state, newest first. A paper decided before the history existed has none. */
export function ReadingHistory({ paperId, enabled = true }: { paperId: string; enabled?: boolean }) {
  const { data, error } = useTriageEvents(paperId, enabled)
  const events = [...(data ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at))
  return (
    // Named, not headed: it sits in a fold already labelled History, once per pass.
    <section aria-label="History">
      {error ? (
        <ErrorAlert message={error.message} />
      ) : data && events.length === 0 ? (
        <p className="mt-1.5 text-sm text-muted-foreground">No changes recorded yet.</p>
      ) : (
        <ol className="mt-1.5 space-y-1 text-sm">
          {events.map((e) => {
            const row = describeEvent(e)
            return (
              <li key={e.id} className="tabular-nums">
                {[row.when, row.what, row.why, row.where].filter(Boolean).join(' · ')}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
