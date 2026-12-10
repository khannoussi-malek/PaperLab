import { noteHref, pageHref } from '@/router/route'
import { useNuggetTouches } from '@/services/queries/nuggets'

/** First pass: the reader's nuggets from other papers that this paper comes close to, each with this paper's closest
 * page. Hidden while loading, on error, and when there are none: it's a pointer, never a blocker. */
export function NuggetTouchesSection({ paperId }: { paperId: string }) {
  const { data } = useNuggetTouches(paperId)
  if (!data?.length) return null
  return (
    <section aria-labelledby="nugget-touches-heading" className="flex flex-col gap-1.5">
      <h2 id="nugget-touches-heading" className="text-sm font-semibold">
        Touches your nuggets
      </h2>
      <p className="text-xs text-muted-foreground">Your nuggets from other papers that this one comes close to.</p>
      <ul className="flex flex-col gap-1 text-sm">
        {data.map((touch) => (
          <li key={touch.note_id} className="flex flex-wrap items-baseline gap-x-2">
            <a href={noteHref(touch.paper_id, touch.note_id)} className="text-primary underline-offset-2 hover:underline">
              {touch.text}
            </a>
            <a href={pageHref(paperId, touch.page)} className="text-xs text-muted-foreground underline-offset-2 hover:underline">
              closest on p. {touch.page}
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
