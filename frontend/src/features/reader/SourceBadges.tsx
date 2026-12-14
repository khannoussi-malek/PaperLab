import type { Paper } from '@/entities'
import { Badge } from '@/components/ui/badge'
import { SOURCE_TYPES } from './paperForm'
import { isPublishedCopy, venueShort } from './publishedChip'

const EVIDENCE: Record<Paper['evidence_access'], string> = {
  full_text: 'Full text',
  abstract: 'Abstract only',
  metadata: 'Metadata only',
}

/** The one mark of a paper saved without its PDF: the library rows, the reader and the previews all show this badge. */
export function NoPdfBadge() {
  return <Badge variant="secondary" className="no-pdf font-normal">No PDF yet</Badge>
}

/** "Peer-reviewed", "Preprint · not peer-reviewed", or nothing while it is unknown: a guess would be worse than silence. */
function peerReviewLabel(paper: Paper): string | null {
  if (paper.peer_reviewed === 'true') return 'Peer-reviewed'
  if (paper.peer_reviewed === 'false') return paper.source_type === 'preprint' ? 'Preprint · not peer-reviewed' : 'Not peer-reviewed'
  return null
}

function PublishedChip({ paper }: { paper: Paper }) {
  const venue = paper.published_venue
  const content = (
    <>
      Published:
      {venue && (
        <>
          {' '}
          <span className="inline-block max-w-[16rem] truncate align-bottom" title={venue}>{venueShort(venue)}</span>
        </>
      )}
      {paper.year ? ` ${paper.year}` : ''}
    </>
  )
  return (
    <Badge variant="outline" className="published-version font-normal" asChild={Boolean(paper.published_doi)}>
      {paper.published_doi ? (
        <a href={`https://doi.org/${paper.published_doi}`} target="_blank" rel="noreferrer">{content}</a>
      ) : (
        <span>{content}</span>
      )}
    </Badge>
  )
}

/** A list row's chips: only what sets a paper apart from a normal one (peer-reviewed, with its PDF read), so a chip in
 * the list always means something. The preview and the reader show the whole set. */
export function UnusualBadges({ paper }: { paper: Paper }) {
  const review = isPublishedCopy(paper) ? null : peerReviewLabel(paper)
  const preprint = paper.source_type === 'preprint' && paper.peer_reviewed !== 'true' && !isPublishedCopy(paper)
  return (
    <>
      {paper.is_retracted && <Badge variant="destructive" className="retracted font-normal">Retracted</Badge>}
      {paper.has_pdf === false && <NoPdfBadge />}
      {paper.has_pdf !== false && paper.evidence_access && paper.evidence_access !== 'full_text' && (
        <Badge variant="outline" className="evidence-access font-normal">{EVIDENCE[paper.evidence_access]}</Badge>
      )}
      {preprint ? (
        <Badge variant="outline" title={review ?? undefined} className="peer-review font-normal">Preprint</Badge>
      ) : (
        paper.peer_reviewed === 'false' && review && <Badge variant="outline" className="peer-review font-normal">{review}</Badge>
      )}
    </>
  )
}

/** Where a paper comes from and how much of it the library can read: the preview's, the reader's and the sorting desk's
 * chips. `noPdf` off where "No PDF yet" already shows. */
export function SourceBadges({ paper, noPdf = true }: { paper: Paper; noPdf?: boolean }) {
  const published = isPublishedCopy(paper)
  const type = SOURCE_TYPES.find((t) => t.value === paper.source_type)?.label
  const review = peerReviewLabel(paper)
  return (
    <>
      {noPdf && paper.has_pdf === false && <NoPdfBadge />}
      {published && <PublishedChip paper={paper} />}
      {!published && type && <Badge variant="secondary" className="source-type font-normal">{type}</Badge>}
      {!published && review && <Badge variant="outline" className="peer-review font-normal">{review}</Badge>}
      {/* "No PDF yet" already says there is only metadata; an abstract is still worth saying. */}
      {!(paper.has_pdf === false && paper.evidence_access === 'metadata') && (
        <Badge variant="outline" className="evidence-access font-normal">{EVIDENCE[paper.evidence_access]}</Badge>
      )}
    </>
  )
}
