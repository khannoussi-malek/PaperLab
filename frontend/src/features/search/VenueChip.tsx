import { cn } from '@/lib/utils'

// M91: what each venue tier means (backend core/search/venue_tier.py). A ranking prior, never a verdict on the paper.
const TIER_MEANING: Record<number, string> = {
  1: 'Top venue: CORE A* conference, or a journal at the top level of JUFO, CCF, ABDC or FT50',
  2: 'Strong venue: CORE A conference, or a leading journal (JUFO 2, Norway level 2, CCF B, ABDC A)',
  3: 'Peer-reviewed venue: CORE B/C conference, a workshop, or a journal on a national list (JUFO 1, Norway level 1)',
  4: 'Not peer-reviewed yet: a preprint or a thesis',
  5: 'On none of the ranking lists: could be new or niche, could be a predatory journal or a grey upload',
}
const TIER_STYLE: Record<number, string> = {
  1: 'border-primary/40 bg-primary/10 text-primary',
  2: 'border-primary/25 text-primary',
  3: 'border-border text-foreground',
  4: 'border-dashed border-border text-muted-foreground',
  5: 'border-dashed border-border text-muted-foreground/80',
}
const CHIP = 'shrink-0 rounded-full border px-1.5 py-px text-[11px] leading-4 whitespace-nowrap'

/** The venue's rank, named by the list behind it ("CORE A*", "JUFO 2", "Preprint"), and "Partial match" when the
 * hit doesn't mention every part of its search. Nothing until the venue is ranked or the hit is checked. */
export function VenueChip({
  tier,
  rank,
  queryMatch,
  graphLinks,
}: {
  tier?: number | null
  rank?: string | null
  queryMatch?: boolean | null
  /** M92: how many of the workspace's papers this hit links to by citation. */
  graphLinks?: number | null
}) {
  if (!(tier && rank) && queryMatch !== false && !graphLinks) return null
  return (
    <>
      {!!graphLinks && (
        <span
          title="Found through citations: papers in this workspace, or results you marked relevant, cite it or are cited by it"
          className={cn(CHIP, 'border-emerald-600/40 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300')}
        >
          Linked to {graphLinks} of your papers
        </span>
      )}
      {tier && rank && (
        <span data-tier={tier} title={TIER_MEANING[tier]} className={cn(CHIP, TIER_STYLE[tier])}>
          {rank}
        </span>
      )}
      {queryMatch === false && (
        <span title="Doesn't mention every part of the search in its title, abstract or venue" className={cn(CHIP, 'border-dashed border-amber-500/50 text-amber-700 dark:text-amber-400')}>
          Partial match
        </span>
      )}
    </>
  )
}
