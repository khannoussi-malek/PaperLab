import type { KeyAuthor, KeyVenue } from '@/entities'

const counts = ({ papers, works }: { papers: number; works: number }) =>
  `in ${papers} of your papers' references · ${works} works`

/** Who and where the scope's bibliographies keep citing. Authors count by Semantic Scholar id, so one person's
 * spellings are one row. Hidden when both lists are empty. */
export function KeySection({ authors, venues }: { authors: KeyAuthor[]; venues: KeyVenue[] }) {
  if (authors.length === 0 && venues.length === 0) return null
  return (
    <section aria-labelledby="key-heading" className="flex flex-col gap-2">
      <div>
        <h2 id="key-heading" className="font-heading text-xl font-semibold">
          Key authors and venues
        </h2>
        <p className="text-sm text-muted-foreground">
          The researchers and venues your papers keep citing. Look at what the authors published lately.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">Authors</h3>
          {authors.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No author is in the references of two of your papers yet. References fetched before authors were counted
              need fetching again.
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {authors.map((author) => (
                <li key={author.id} className="text-sm">
                  <a
                    href={`https://www.semanticscholar.org/author/${encodeURIComponent(author.id)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline-offset-2 hover:underline"
                  >
                    {author.name}
                  </a>{' '}
                  <span className="text-muted-foreground">{counts(author)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {venues.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-medium">Venues</h3>
            <ul className="flex flex-col gap-1">
              {venues.map((venue) => (
                <li key={venue.name} className="text-sm">
                  <span>{venue.name}</span> <span className="text-muted-foreground">{counts(venue)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
