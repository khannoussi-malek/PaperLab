import { BookOpen, LoaderCircle, TriangleAlert } from 'lucide-react'
import type { Paper } from '@/entities'
import { paperFileUrl } from '@/services/api'
import { glass } from '@/components/glass'
import { Button } from '@/components/ui/button'
import { readerHref } from '@/router/route'
import { cn } from '@/lib/utils'
import { detailsSourceLine } from '../reader/detailsSource'
import { isEmbedding } from './EmbeddingFlight'
import { EmbeddingProgress } from './EmbeddingProgress'
import { NoPdfBadge, SourceBadges } from '../reader/SourceBadges'
import { GetPdfActions } from './GetPdfActions'
import { FirstPage } from './FirstPage'
import { pageCountLabel } from '@/entities/paperMeta'

const addedDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

/** The page area of a paper saved without a PDF: no sheet to draw, so it says so and where its details came from. */
function NoPdfPlaceholder({ paper }: { paper: Paper }) {
  const source = detailsSourceLine(paper)
  return (
    <div className="flex aspect-[612/792] w-full flex-col items-center justify-center gap-3 rounded-sm bg-muted/60 p-6 text-center text-sm">
      <p className="flex flex-col items-center gap-2 text-muted-foreground">
        <NoPdfBadge />
        {source}
      </p>
      <GetPdfActions key={paper.id} paperId={paper.id} title={paper.title} />
    </div>
  )
}

/** The page area while a paper has no readable PDF yet: still ingesting, or failed. */
function PagePlaceholder({ paper }: { paper: Paper }) {
  const failed = paper.status === 'failed'
  return (
    <div className="grid aspect-[612/792] w-full place-items-center rounded-sm bg-muted/60 p-6 text-center text-sm">
      {failed ? (
        <p className="flex flex-col items-center gap-2 text-destructive">
          <TriangleAlert aria-hidden />
          {paper.status_error ?? 'This paper could not be processed.'}
        </p>
      ) : (
        <div className="flex w-full flex-col items-center gap-2 text-muted-foreground">
          <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
          <p>Processing ({paper.status})…</p>
          {isEmbedding(paper) && <EmbeddingProgress key={paper.id} paperId={paper.id} className="mt-2 w-full" />}
        </div>
      )}
    </div>
  )
}

export function PaperPreview({ paper }: { paper: Paper }) {
  const facts = [paper.year, paper.venue, pageCountLabel(paper.page_count)].filter(Boolean)
  const fileUrl = paperFileUrl(paper.id)

  return (
    <aside
      aria-label="Paper preview"
      className={cn('paper-preview flex flex-col gap-4 rounded-xl p-4 ring-1 ring-glass-border', glass)}
    >
      {paper.has_pdf === false ? (
        <NoPdfPlaceholder paper={paper} />
      ) : paper.status === 'ready' ? (
        <FirstPage key={fileUrl} url={fileUrl} title={paper.title} />
      ) : (
        <PagePlaceholder paper={paper} />
      )}

      <div className="flex flex-col gap-1">
        <h2 className="font-heading text-xl leading-snug font-semibold wrap-anywhere">{paper.title}</h2>
        {paper.authors.length > 0 && <p className="text-sm">{paper.authors.join(', ')}</p>}
        {facts.length > 0 && <p className="text-sm text-muted-foreground">{facts.join(' · ')}</p>}
        <div className="my-1 flex flex-wrap items-center gap-1"><SourceBadges paper={paper} noPdf={false} /></div>
        <p className="text-xs text-muted-foreground">Added {addedDate(paper.created_at)}</p>
        {paper.doi && (
          <a
            href={`https://doi.org/${encodeURIComponent(paper.doi)}`}
            target="_blank"
            rel="noreferrer"
            className="w-fit text-xs text-primary hover:underline"
          >
            doi:{paper.doi}
          </a>
        )}
      </div>

      {paper.abstract && <p className="line-clamp-6 text-sm text-muted-foreground">{paper.abstract}</p>}

      <Button asChild variant="outline" className="self-start">
        <a href={readerHref(paper.id)}>
          <BookOpen aria-hidden />
          Open in reader
        </a>
      </Button>
    </aside>
  )
}
