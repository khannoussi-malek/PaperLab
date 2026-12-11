import { useSimilarPapers } from '@/services/queries'
import { LoadError } from '@/components/ErrorAlert'
import { CandidateList } from './CandidateList'

/** The reader's Similar tab. Asks Semantic Scholar only once the tab has been opened. */
export function SimilarTab({ paperId, active }: { paperId: string; active: boolean }) {
  const similar = useSimilarPapers(paperId, active)
  return (
    // Shown inside Related, which scrolls and pads it.
    <section className="flex flex-col gap-3" aria-label="Similar papers">
      <p className="text-sm text-muted-foreground">Papers like this one, suggested by Semantic Scholar.</p>
      {similar.isError && <LoadError message={similar.error.message} onRetry={() => void similar.refetch()} />}
      {similar.data !== undefined ? (
        <CandidateList candidates={similar.data} empty="Semantic Scholar has no suggestions for this paper." />
      ) : (
        !similar.isError && <p className="text-muted-foreground">Finding similar papers…</p>
      )}
    </section>
  )
}
