import { useEffect, useState } from 'react'
import { useChunksOnPage, useEvidenceCard, useGenerateEvidenceCard } from '@/services/queries'
import { usePaperSections } from '@/services/queries/lenses'
import { useSectionReads } from '@/services/queries/quiz'
import { usePaperChecks } from '@/services/queries/noteChecks'
import { useNotes } from '@/services/queries/notes'
import { evidenceGate, useGuidedReading } from '@/lib/guidedGate'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Term } from '@/components/Term'
import type { PdfRect } from '@/lib/coords'
import { LeftOut, Making, NeedsFullText, SourceBadge } from './EvidenceBits'
import { FIELDS, cellView, errorWords, failureReason } from './evidenceFields'

type Props = {
  paperId: string
  /** False for a paper saved without its PDF: a card is built from the full text, so there is none to make. */
  hasPdf?: boolean
  /** Scrolls the reader to a page and flashes the rects there. */
  onShowRegion: (page: number, rects: PdfRect[]) => void
}

/** The reader's "Evidence card" section: the card's values with page links that jump to the cited passage. */
export function EvidencePanel({ paperId, hasPdf = true, onShowRegion }: Props) {
  const card = useEvidenceCard(paperId)
  const generate = useGenerateEvidenceCard()
  const [jump, setJump] = useState<{ page: number; chunkId: string | null; id: number } | null>(null)
  const chunks = useChunksOnPage(paperId, jump?.page ?? null)
  // Guided reading: the card waits until the sections are ticked, or the summary note has a check (spec §8).
  const [guided] = useGuidedReading()
  const [showAnyway, setShowAnyway] = useState(false)
  const sections = usePaperSections(paperId)
  const reads = useSectionReads(paperId)
  const notes = useNotes(paperId)
  const checks = usePaperChecks(paperId)
  const summaryIds = new Set((notes.data ?? []).filter((note) => note.kind === 'summary').map((note) => note.id))
  const summaryChecked = (checks.data ?? []).some((check) => summaryIds.has(check.note_id))
  const gate = evidenceGate(guided, sections.data?.sections ?? [], new Set(reads.data ?? []), summaryChecked)

  // The chunk's rects arrive after the click; flash the page once they do (a page alone still jumps, rect-less).
  useEffect(() => {
    if (!jump || !chunks.data) return
    onShowRegion(jump.page, chunks.data.find((c) => c.id === jump.chunkId)?.bbox ?? [])
    setJump(null)
  }, [jump, chunks.data, onShowRegion])

  const request = (regenerate: boolean) => generate.mutate({ paperId, regenerate, confirm: false })
  const data = card.data
  if (!hasPdf) {
    return (
      <aside className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4" aria-label="Evidence card">
        <div className="grid place-items-center gap-2 rounded-xl border border-dashed border-glass-border px-4 py-10 text-center">
          <NeedsFullText />
        </div>
      </aside>
    )
  }
  // Guided: no card until the sections are known, so it doesn't show for a moment and then fold.
  if (guided && !showAnyway && sections.isPending) return <aside className="flex min-h-0 flex-1 flex-col p-4" aria-label="Evidence card" />
  if (gate.folded && !showAnyway) {
    return (
      <aside className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4" aria-label="Evidence card">
        <p className="rounded-xl border border-dashed border-glass-border px-4 py-10 text-center text-sm text-muted-foreground">
          Read the paper first ({gate.left} {gate.left === 1 ? 'section' : 'sections'} left), or{' '}
          <Button variant="link" size="sm" className="h-auto p-0 text-sm" onClick={() => setShowAnyway(true)}>
            Show anyway
          </Button>
          .
        </p>
      </aside>
    )
  }
  return (
    <aside className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4" aria-label="Evidence card">
      {(card.error ?? generate.error) && (
        <Alert variant="destructive"><AlertDescription>{errorWords((card.error ?? generate.error)!.message)}</AlertDescription></Alert>
      )}
      {data === null && (
        <div className="grid place-items-center gap-2 rounded-xl border border-dashed border-glass-border px-4 py-10 text-center">
          <p className="text-sm text-muted-foreground">No evidence card for this paper yet.</p>
          <Button variant="outline" size="sm" onClick={() => request(false)}>Generate evidence card</Button>
        </div>
      )}
      {data?.status === 'generating' && <Making title="this paper" />}
      {data?.status === 'failed' && (
        <div className="flex flex-col items-start gap-2 text-sm">
          <p className="text-muted-foreground">{data.error ? failureReason(data.error) : 'No evidence card for this paper yet.'}</p>
          <Button variant="outline" size="sm" onClick={() => request(false)}>{data.error ? 'Try again' : 'Generate evidence card'}</Button>
        </div>
      )}
      {data?.status === 'ready' &&
        FIELDS.map((f) => {
          const view = cellView(data, f.key)
          return (
            <section key={f.key} aria-label={f.label} className="flex flex-col gap-1.5">
              <h3 className="text-sm font-semibold">{f.label}</h3>
              {view.shown.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  <Term term="nothingFound">Nothing found</Term>
                </p>
              )}
              <ul className="flex flex-col gap-1.5">
                {view.shown.map((s) => (
                  <li key={s.index} className="flex flex-col gap-1 text-sm">
                    <span>{s.text}</span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      {s.page !== null && (
                        <Button
                          variant="link"
                          size="sm"
                          className="h-auto p-0 text-xs"
                          aria-label={`Go to page ${s.page}`}
                          onClick={() => setJump({ page: s.page!, chunkId: s.chunkId, id: Date.now() })}
                        >
                          p. {s.page}
                        </Button>
                      )}
                      <SourceBadge edited={view.edited} />
                    </span>
                  </li>
                ))}
              </ul>
              <LeftOut count={view.leftOut} />
            </section>
          )
        })}
    </aside>
  )
}
