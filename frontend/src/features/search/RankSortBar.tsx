import { Info } from 'lucide-react'
import type { ComponentProps } from 'react'
import type { RankedHits } from '@/entities'
import type { HitSort } from '@/features/search/hitSort'
import { unratedText } from '@/features/search/searchSetupText'
import { SpotCheckLine } from '@/features/search/SpotCheckLine'

const SELECT = 'h-7 max-lg:max-w-36 rounded-md border border-input bg-background px-1.5 text-xs text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

/** The results' order, in the toolbar. The score filter belongs to the AI's scores, so it shows with that order, and
 * while it is at work in another one; ranked order ignores it. */
export function SortSelect({
  sort,
  onSortChange,
  minRelevance = null,
  onMinRelevanceChange,
}: {
  sort: HitSort
  onSortChange: (sort: HitSort) => void
  minRelevance?: number | null
  onMinRelevanceChange?: (value: number | null) => void
}) {
  return (
    <>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>Sort</span>
        <select aria-label="Sort results" value={sort} onChange={(event) => onSortChange(event.target.value as HitSort)} className={SELECT}>
          <option value="best">Best for this workspace</option>
          <option value="found">Found order</option>
          <option value="ranked">Most likely relevant first</option>
          <option value="year">Newest publication first</option>
          <option value="ai">AI score, highest first</option>
        </select>
      </label>
      {onMinRelevanceChange && (sort === 'ai' || (sort !== 'ranked' && minRelevance != null)) && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Score ≥</span>
          <select
            aria-label="Score ≥"
            value={minRelevance ?? ''}
            onChange={(event) => onMinRelevanceChange(event.target.value ? Number(event.target.value) : null)}
            className={SELECT}
          >
            <option value="">Any</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  )
}

const LONG_STREAK = 50 // not relevant this often in a row: the reader starts to wonder whether to stop

/** Whether the server's recall test is passed or, on the way there, how many more decisions would settle it. */
const stopText = ({ streak, threshold, show_stop_hint }: RankedHits) => {
  const run = streak > 0 ? `Your last ${streak} decisions were all not relevant. ` : ''
  return run + (show_stop_hint
    ? "You have very likely found at least 95% of this workspace's relevant papers."
    : `${Math.max(1, threshold - streak).toLocaleString('en')} more in a row would show you've very likely found 95% of this workspace's relevant papers.`)
}

/** What the chosen order has to say, if anything: in ranked order what the ranking knows so far (M31a), in AI order
 * how many results have no score. Text only: the stop hint never stops, hides or decides anything (spec §3.2). */
export function RankNotes({
  sort,
  ranked,
  spotCheck,
  unrated = 0,
}: {
  sort: HitSort
  ranked?: RankedHits
  /** Absent where the list isn't the whole pool (a saved search's inbox). */
  spotCheck?: Omit<ComponentProps<typeof SpotCheckLine>, 'left'>
  unrated?: number
}) {
  const aiNote = sort === 'ai' && unrated > 0
  if (!aiNote && !(sort === 'ranked' && ranked)) return null
  const checking = spotCheck?.check != null
  return (
    <div className="flex flex-col gap-1.5 border-b px-3 py-1.5 text-xs text-muted-foreground">
      {aiNote && <p>{unratedText(unrated)}</p>}
      {sort === 'ranked' && ranked && !ranked.trained && (
        <p className="flex items-center gap-1.5">
          <Info aria-hidden className="size-3.5 shrink-0" />
          Ranking learns once you've marked at least one hit relevant and one not relevant.
        </p>
      )}
      {!checking && sort === 'ranked' && ranked?.trained && (
        <p>
          Showing the {Math.min(ranked.items.length, 200)} most likely relevant of {ranked.total_unscreened} unscreened.
        </p>
      )}
      {sort === 'ranked' && ranked && (checking || ranked.show_stop_hint || (ranked.trained && ranked.streak >= LONG_STREAK)) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {!checking && (
            <p role="status" className="flex items-center gap-1.5">
              <Info aria-hidden className="size-3.5 shrink-0" />
              {stopText(ranked)}
            </p>
          )}
          {spotCheck && <SpotCheckLine {...spotCheck} left={ranked.total_unscreened} />}
        </div>
      )}
    </div>
  )
}
