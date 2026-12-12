import { useState, type ReactNode } from 'react'
import { usePaperBriefs, useSetSectionRole } from '@/services/queries/lenses'
import { useSectionReads } from '@/services/queries/quiz'
import { briefGate, useGuidedReading } from '@/lib/guidedGate'
import { Button } from '@/components/ui/button'
import { ErrorAlert, LoadError } from '@/components/ErrorAlert'
import { NO_PDF_LENS_TEXT, lensNotice, lensSections } from './lenses'
import { BriefCard } from './BriefCard'
import { SectionRow } from './SectionRow'
import { NumberSuggestionsDialog } from '@/features/datasets/NumberSuggestionsDialog'
import { useBriefStream } from './useBriefStream'
import type { LensReader } from './useLensReader'

// hasPdf: the paper has its PDF. A paper without one has no sections, so the tab says so and nothing else (R1).
type Props = { paperId: string; reader: LensReader; hasPdf: boolean }

/** The Lens tab (spec §5): the lens's label, what it can't show, then its sections, each with Change role. */
export function LensPanel({ paperId, reader, hasPdf }: Props) {
  const setRole = useSetSectionRole(paperId)
  // The section whose numbers the AI is suggesting (D33); undefined: none open. null is the untitled first section.
  const [numbersFor, setNumbersFor] = useState<string | null | undefined>(undefined)
  const briefs = usePaperBriefs(paperId)
  const { stream, generate } = useBriefStream(paperId)
  const reads = useSectionReads(paperId)
  const [guided] = useGuidedReading()
  const [showAnyway, setShowAnyway] = useState(false)
  const { lens, sectionsQuery } = reader
  if (!hasPdf) return <Shell><p className="lens-notice text-sm text-muted-foreground">{NO_PDF_LENS_TEXT}</p></Shell>
  if (sectionsQuery.error) {
    return (
      <Shell>
        <LoadError message={sectionsQuery.error.message} onRetry={() => void sectionsQuery.refetch()} />
      </Shell>
    )
  }
  if (!lens) return <Shell><p role="status" className="text-sm text-muted-foreground">Reading the sections…</p></Shell>
  const notice = lensNotice(lens, hasPdf, reader.headed)
  const gate = briefGate(guided, lens.chunk_ids, reader.sections, new Set(reads.data ?? []))
  return (
    <Shell>
      <h3 className="text-sm font-medium text-muted-foreground">{lens.label}</h3>
      {notice && <p className="lens-notice text-sm text-muted-foreground">{notice.text}</p>}
      {lens.id !== 'full' && notice?.kind !== 'empty' && (
        gate.folded && !showAnyway ? (
          <p className="min-h-20 text-sm text-muted-foreground">
            This brief covers sections you haven&apos;t ticked yet ({gate.left} left). Read them first, or{' '}
            <Button variant="link" size="sm" className="h-auto p-0 text-sm" onClick={() => setShowAnyway(true)}>
              Show anyway
            </Button>
            .
          </p>
        ) : briefs.error ? (
          <LoadError message={briefs.error.message} onRetry={() => void briefs.refetch()} />
        ) : briefs.isPending ? (
          // Same height as the idle card's line, so the card doesn't jump when the briefs arrive.
          <p role="status" className="min-h-20 text-sm text-muted-foreground">Looking for a saved brief…</p>
        ) : (
          <BriefCard
            lens={lens}
            saved={briefs.data?.find((brief) => brief.lens === lens.id) ?? null}
            stream={stream}
            onGenerate={() => void generate(lens.id, lens.label)}
            onCite={(source) => reader.jump(source.page, source.bbox ?? [])}
          />
        )
      )}
      {setRole.error && <ErrorAlert message={setRole.error.message} />}
      <ul aria-label="Sections" className="lens-sections flex flex-col gap-0.5">
        {lensSections(reader.sections, lens).map((section) => (
          <SectionRow
            key={section.first_chunk_id}
            section={section}
            busy={setRole.isPending}
            onJump={() => reader.jumpToChunk(section.first_chunk_id)}
            onRoleChange={(role) => section.title !== null && setRole.mutate({ section_title: section.title, role })}
            onSuggestNumbers={hasPdf ? () => setNumbersFor(section.title) : undefined}
          />
        ))}
      </ul>
      {numbersFor !== undefined && (
        <NumberSuggestionsDialog paperId={paperId} sectionTitle={numbersFor} onClose={() => setNumbersFor(undefined)} />
      )}
    </Shell>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return (
    // Shown inside First pass's fold, which pads and scrolls it.
    <section aria-label="Section by section" className="lens-panel flex flex-col gap-3">
      {children}
    </section>
  )
}
