import type { SnowballStats } from '@/entities'

const S2_REFUSED = 'Semantic Scholar refused: add a free key in Settings → Paper sources.'
const OPENALEX_REFUSED = 'OpenAlex refused, its free daily use may be spent: try again tomorrow, or add a free key in Settings → Paper sources.'

// Stored texts look like "HTTP 429 from api.semanticscholar.org" (the app) or "Client error '429 Too Many
// Requests' for url ..." (httpx); a bare number elsewhere (a DOI) is not a status.
const REFUSED = /\bHTTP (429|401)\b|\b(429 Too Many Requests|401 Unauthorized)\b/

/** Plain words for a 429/401 from either source (OpenAlex is asked first, so it is named first); anything else is
 * shown as-is. */
export const friendlySnowballError = (raw: string) =>
  !REFUSED.test(raw) ? raw : raw.includes('api.openalex.org') ? OPENALEX_REFUSED : S2_REFUSED

export const skippedSeedsText = (n: number) => `Skipped ${n} seed(s) that OpenAlex and Semantic Scholar don't know.`

/** The Runs-list summary of a snowball run: counts over all seeds, and the first seed error if any. */
export function snowballLine(s: SnowballStats): { counts: string; error: string | null } {
  const sum = (k: 'cites' | 'cited_by') => s.seeds.reduce((n, x) => n + x.found[k], 0)
  const skipped = s.seeds.filter((x) => x.skipped !== null).length
  const err = s.seeds.find((x) => x.error)?.error ?? null
  return {
    counts: `${sum('cited_by')} citing · ${sum('cites')} cited · ${skipped} skipped`,
    error: err === null ? null : friendlySnowballError(err),
  }
}
