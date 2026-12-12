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

/** Where a paper comes from and how much of it the library can read; one set of chips for the list rows and the reader. */
export function SourceBadges({ paper }: { paper: Paper }) {
  const published = isPublishedCopy(paper)
  const type = SOURCE_TYPES.find((t) => t.value === paper.source_type)?.label
  const review = peerReviewLabel(paper)
  return (
    <>
      {paper.has_pdf === false && <NoPdfBadge />}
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
