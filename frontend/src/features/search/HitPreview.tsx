import { useRef, useState, type ReactNode } from 'react'
import { sileo } from 'sileo'
import type { Hit, HitReviewUpdate } from '@/entities'
import { glass } from '@/components/glass'
import { Button } from '@/components/ui/button'
import { pageLink } from '@/entities/candidateMeta'
import { copyText } from '@/lib/clipboard'
import { cn } from '@/lib/utils'
import { EXCLUDE_REASONS, RATING_FAILED, canAccept, failedRating, reasonLabel, sourceLabel } from '@/features/search/hitReview'
import { WhyTrail } from '@/features/snowball-tree/WhyTrail'
import { HitSnowball } from '@/features/search/HitSnowball'
import { openLinks } from '@/features/search/openLinks'
import { SuggestionChip, SuggestionWhy } from '@/features/search/SuggestionChip'
import { HitHistory } from '@/features/search/HitHistory'

type ExcludeReason = (typeof EXCLUDE_REASONS)[number]

type Props = {
  hit: Hit
  /** With it, a "Why is this here?" trail shows under the title. */
  workspaceId?: string
  /** Inside the Snowball tree's side panel, which has its own snowball and Navigate buttons. */
  inTree?: boolean
  /** Inside the Full details dialog: one plain column (the dialog is the frame and shows the title), DOI link, styled PDF picker. */
  wide?: boolean
  /** Wide only: rendered between the facts and the abstract (the AI fit). */
  extra?: ReactNode
  onReview: (hitId: string, body: HitReviewUpdate) => void
  /** After Enter in the reason picker marks a result not relevant: the search list takes the focus back. */
  onReasonDone?: () => void
  /** Turns the AI's include or exclude into the decision; without it the panel only shows the suggestion. */
  onAccept?: (hitId: string) => void
  acceptPending?: boolean
  onAddPdf: (hitId: string) => void
  addPdfPending: boolean
  onUpload: (hitId: string, file: File) => void
  uploadPending: boolean
}

/** The hovered or focused hit's title, byline and abstract, plus the same stage-1 triage HitMenu offers and (for
 * a hit with no PDF yet) acquisition options like ManualAcquisitionTab's — same split as the library's
 * PaperList/PaperPreview, but this panel also carries the actions: reading, deciding relevance and getting the
 * PDF are all the same moment here, instead of PaperPreview's read-only "Open in reader" button. HitMenu/
 * HitContextMenu stay available too, for triage without hovering (keyboard, touch, or a quick pass across many
 * rows). A hit whose candidate never matched an ExternalRef (title/authors/year/venue/abstract/doi all null)
 * falls back to the normalized_title every hit always has, and shows nothing else.
 *
 * PDF acquisition is deliberately per-hit, not bulk: adding a PDF is what starts ingestion (chunking, embedding)
 * for that paper, and there is no "import everything in this filter" action anywhere in this feature — the user
 * decides, one paper at a time, when that cost is worth paying. */
export function HitPreview({ hit, workspaceId, inTree, wide, extra, onReview, onReasonDone, onAccept, acceptPending, onAddPdf, addPdfPending, onUpload, uploadPending }: Props) {
  const title = hit.title || hit.normalized_title
  const byline = [hit.authors?.join(', ') || null, hit.year, hit.venue].filter(Boolean).join(' · ')
  const [reason, setReason] = useState<ExcludeReason | ''>('')
  const [copyError, setCopyError] = useState<string | null>(null)
  // Only doi ever reaches HitOut, so pageLink's other identifiers are always null here — same as
  // ManualAcquisitionTab, just fed less to work with.
  const openPage = pageLink({ doi: hit.doi ?? null, external_ids: {} })
  const fileInput = useRef<HTMLInputElement>(null)
  const codeAndData = openLinks(hit.abstract)
  const needsAcquisition = hit.acquisition_status !== 'imported' && hit.acquisition_status !== 'manual'

  const markNotRelevant = () => {
    if (!reason) return
    onReview(hit.id, { stage1_status: 'not_relevant', stage1_exclude_reason: reason })
    setReason('')
  }

  async function copyDoi(doi: string) {
    try {
      await copyText(doi)
      setCopyError(null)
      sileo.success({ title: 'DOI copied', description: doi })
    } catch (error) {
      setCopyError(error instanceof Error ? error.message : 'Could not copy.')
    }
  }

  // Deciding is the step's job, so in the side panel it comes right under the title (R and M work on the list too).
  const decision = (
    <div className={cn('flex flex-col gap-2', wide && 'mt-2 border-t border-glass-border pt-3')}>
      <div className="flex gap-2">
        <Button type="button" size="sm" aria-pressed={hit.stage1_status === 'relevant'} variant={hit.stage1_status === 'relevant' ? 'default' : 'outline'} onClick={() => onReview(hit.id, { stage1_status: 'relevant' })}>
          Relevant
        </Button>
        <Button type="button" size="sm" aria-pressed={hit.stage1_status === 'maybe'} variant={hit.stage1_status === 'maybe' ? 'default' : 'outline'} onClick={() => onReview(hit.id, { stage1_status: 'maybe' })}>
          Maybe
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor="hit-preview-reason" className="sr-only">
          Exclusion reason
        </label>
        <select
          id="hit-preview-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value as ExcludeReason | '')}
          onKeyDown={(event) => {
            // N on the list lands here; Enter with a reason decides, Escape backs out, and either hands the keyboard back.
            if (event.key === 'Escape') return onReasonDone?.() // back to the list without deciding
            if (event.key !== 'Enter' || !reason) return
            event.preventDefault()
            markNotRelevant()
            onReasonDone?.()
          }}
          aria-label="Exclusion reason"
          className="h-8 min-w-0 flex-1 rounded-lg border bg-background px-2 text-sm"
        >
          <option value="">Select a reason…</option>
          {EXCLUDE_REASONS.map((r) => (
            <option key={r} value={r}>
              {reasonLabel(r)}
            </option>
          ))}
        </select>
        <Button type="button" size="sm" aria-pressed={hit.stage1_status === 'not_relevant'} variant={hit.stage1_status === 'not_relevant' ? 'destructive' : 'outline'} disabled={!reason} onClick={markNotRelevant}>
          Not relevant
        </Button>
      </div>
    </div>
  )

  // On the results list, what you read to decide comes first and where it came from last. The tree's panel and the
  // Full details dialog are about that origin, so they keep it on top.
  const list = !wide && !inTree
  const bylineText = byline && <p className="text-sm text-muted-foreground">{byline}</p>
  const foundVia = hit.sources.length > 0 && (
    <p className="text-xs text-muted-foreground">Found via {hit.sources.map(sourceLabel).join(', ')}</p>
  )
  const origin = workspaceId && (
    <>
      <WhyTrail workspaceId={workspaceId} hitId={hit.id} />
      {list && <HitSnowball key={hit.id} workspaceId={workspaceId} hitId={hit.id} />}
    </>
  )
  const suggestion = failedRating(hit) ? (
    <p className="text-xs text-muted-foreground">{RATING_FAILED}.</p>
  ) : hit.suggestion && (
    <div className="grid gap-1.5 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <SuggestionChip hit={hit} />
        {onAccept && canAccept(hit) && (
          <Button type="button" size="xs" variant="outline" aria-label={`Accept AI suggestion: ${title}`} disabled={acceptPending} onClick={() => onAccept(hit.id)}>
            Accept
          </Button>
        )}
      </div>
      {hit.suggestion_note && <p>{hit.suggestion_note}</p>}
      <SuggestionWhy key={hit.id} hit={hit} />
    </div>
  )

  return (
    <aside
      aria-label="Result preview"
      // h-full: without it this grows to fit its own content (a long abstract easily exceeds the panel's
      // available height) instead of respecting the bounded height its parent already has — its own
      // overflow-y-auto then has nothing left to actually clip, and content spills past the panel instead of
      // scrolling inside it.
      className={cn('hit-preview flex flex-col gap-2', wide ? 'wrap-anywhere' : cn('h-full overflow-x-hidden overflow-y-auto rounded-xl p-4 ring-1 ring-glass-border', glass))}
    >
      {!wide && <h2 className="font-heading text-lg leading-snug font-semibold wrap-anywhere">{title}</h2>}
      {list && bylineText}
      {!wide && decision}
      {list && <p className="text-xs text-muted-foreground">Keys: R relevant · M maybe · N not relevant{onAccept && canAccept(hit) && ' · A accept AI'} · ↑↓ next</p>}
      {list && suggestion}
      {!list && origin}
      {!list && bylineText}
      {wide && hit.doi && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">DOI</span>
          <a href={`https://doi.org/${hit.doi}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">{hit.doi}</a>
          <Button type="button" variant="ghost" size="sm" className="h-auto p-0 text-xs" onClick={() => copyDoi(hit.doi!)}>Copy</Button>
        </p>
      )}
      {!list && foundVia}
      {wide && extra}
      {codeAndData.length > 0 && (
        <p className="flex flex-wrap gap-x-2 text-sm">
          <span className="text-muted-foreground">Code or data</span>
          {codeAndData.map((link) => (
            <a key={link.href} href={link.href} target="_blank" rel="noreferrer" className="text-primary wrap-anywhere hover:underline">{link.label}</a>
          ))}
        </p>
      )}
      {hit.abstract ? (
        <p className="mt-2 text-sm whitespace-pre-line">{hit.abstract}</p>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No abstract available for this result.</p>
      )}
      {inTree && !wide && suggestion}
      {list && <div className="mt-2 grid gap-2 border-t border-glass-border pt-3">{origin}{foundVia}</div>}

      {wide && decision}

      {needsAcquisition && (
        <div className="mt-2 flex flex-col gap-2 border-t border-glass-border pt-3">
          <p className="text-xs font-medium text-muted-foreground">Get the PDF</p>
          <Button type="button" size="sm" disabled={addPdfPending} onClick={() => onAddPdf(hit.id)}>
            {addPdfPending ? 'Adding…' : 'Add PDF'}
          </Button>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <a
              href={`https://scholar.google.com/scholar?q=${encodeURIComponent(title)}`}
              target="_blank"
              rel="noreferrer"
              className="text-primary hover:underline"
            >
              Search by title
            </a>
            {openPage && (
              <a href={openPage} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                Open page
              </a>
            )}
            {!wide && hit.doi && (
              <Button type="button" variant="ghost" size="sm" className="h-auto p-0 text-xs" onClick={() => copyDoi(hit.doi!)}>
                Copy DOI
              </Button>
            )}
          </div>
          {wide ? (
            <>
              <input ref={fileInput} type="file" accept="application/pdf" className="sr-only" tabIndex={-1} aria-hidden="true" aria-label={`Upload PDF for ${title}`} disabled={uploadPending}
                onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onUpload(hit.id, file) }} />
              <Button type="button" variant="outline" size="sm" className="self-start" disabled={uploadPending} onClick={() => fileInput.current?.click()}>Upload PDF</Button>
            </>
          ) : (
          // A native file input has a fixed intrinsic width (~250px) that overflows a narrow panel; w-full lets it shrink.
          <label className="min-w-0">
            <span className="sr-only">{`Upload PDF for ${title}`}</span>
            <input
              type="file"
              accept="application/pdf"
              className="w-full min-w-0 text-xs"
              aria-label={`Upload PDF for ${title}`}
              disabled={uploadPending}
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) onUpload(hit.id, file)
              }}
            />
          </label>
          )}
          {copyError && (
            <p role="alert" className="text-xs text-destructive">
              {copyError}
            </p>
          )}
        </div>
      )}
      {workspaceId && <HitHistory workspaceId={workspaceId} hitId={hit.id} />}
    </aside>
  )
}
