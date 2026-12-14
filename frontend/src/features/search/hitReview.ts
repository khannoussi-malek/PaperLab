import type { Hit } from '@/entities'
import { SOURCE_NAMES } from '@/entities/candidateMeta'

/** Stage-1 exclusion reasons, shared by HitMenu's "Not relevant…" submenu and HitPreview's reason select —
 * kept out of either component file so Fast Refresh doesn't warn about a non-component export. */
export const EXCLUDE_REASONS = ['wrong_topic', 'wrong_study_type', 'duplicate', 'language', 'inaccessible', 'other'] as const

/** Display name for one of `Hit.sources` — every provider that has matched this paper (ExternalRef.sources,
 * trust-order first), shared by HitTable's row label and HitPreview's panel. Reuses candidateMeta's own
 * SOURCE_NAMES instead of a second, independently-maintained copy. Falls back to the raw id for anything unlisted
 * — `Hit.sources` stays a loose string[] (not a Literal union), so a hit can carry a source id the registry has
 * since removed; it should never go unlabeled for that. */
export function sourceLabel(source: string): string {
  return (SOURCE_NAMES as Record<string, string>)[source] ?? source
}

/** Matches a filter box's text against a hit's title and abstract — shared by HitTable and ScreeningTab, so both
 * filter boxes behave the same way. Whichever provider supplied the abstract, a search term can turn up there
 * even when the title doesn't mention it, so a title-only match would miss it. */
export function matchesFilter(hit: Hit, filter: string): boolean {
  const title = (hit.title ?? hit.normalized_title).toLowerCase()
  const abstract = hit.abstract?.toLowerCase() ?? ''
  return title.includes(filter) || abstract.includes(filter)
}

const REASON_LABELS: Record<string, string> = {
  wrong_topic: 'Wrong topic',
  wrong_study_type: 'Wrong study type',
  duplicate: 'Duplicate',
  language: 'Language',
  inaccessible: "Can't access",
  other: 'Other',
  unspecified: 'No reason given',
}

const STATUS_LABELS: Record<string, string> = { relevant: 'Relevant', maybe: 'Maybe', not_relevant: 'Not relevant' }

/** Words for a stage-1 row status; null is unreviewed, an unknown value renders as written. */
export function statusLabel(status: string | null | undefined): string {
  if (status == null || status === '') return 'Unreviewed'
  return STATUS_LABELS[status] ?? status
}

const STAGE2_LABELS: Record<string, string> = { include: 'Included', exclude: 'Excluded' }

/** Words for a stage-2 (full-text) row status; null is not yet assessed. */
export function stage2Label(status: string | null | undefined): string {
  if (status == null || status === '') return 'Not assessed'
  return STAGE2_LABELS[status] ?? status
}

/** Words for a stage-1 reason code; stage-2 free text (or any unknown value) renders as written. */
export function reasonLabel(code: string | null | undefined): string {
  if (code == null || code === '') return REASON_LABELS.unspecified
  return REASON_LABELS[code] ?? code
}

const FLAG_WORDS: Record<string, string> = {
  no_abstract: 'no abstract',
  quote_dropped: "a quote didn't match",
  model_error: 'model error',
}
export const flagWords = (flag: string): string => FLAG_WORDS[flag] ?? flag

const SUGGESTION_WORDS: Record<string, string> = { include: 'include', exclude: 'exclude', unsure: 'unsure' }

export const RATING_FAILED = "The AI couldn't rate this one"

/** The AI looked and could not rate it: no suggestion, whatever the stored value says. */
export const failedRating = (hit: Hit) => (hit.suggestion_flags ?? []).includes('model_error')

/** A result row's one status: the reader's decision, else what the AI suggests, else "Unreviewed". "check" stands for
 * any warning on the suggestion (low confidence, a quote that isn't there); the side panel and the row menu say which. */
export function rowStatus(hit: Hit): string {
  if (hit.stage1_status || !hit.suggestion) return statusLabel(hit.stage1_status)
  if (failedRating(hit)) return 'AI: no rating'
  const score = hit.suggestion_relevance == null ? '' : ` ${hit.suggestion_relevance}/5`
  const warned = hit.suggestion_confidence === 'low' || (hit.suggestion_flags ?? []).length > 0
  return `AI: ${SUGGESTION_WORDS[hit.suggestion] ?? hit.suggestion}${score}${warned ? ' · check' : ''}`
}

/** The AI's whole suggestion on one line, warnings in words; null without one. */
export function suggestionDetail(hit: Hit): string | null {
  if (!hit.suggestion) return null
  if (failedRating(hit)) return RATING_FAILED
  return [
    `AI suggests: ${SUGGESTION_WORDS[hit.suggestion] ?? hit.suggestion}`,
    hit.suggestion === 'exclude' && reasonLabel(hit.suggestion_reason ?? 'other').toLowerCase(),
    hit.suggestion_relevance != null && `${hit.suggestion_relevance}/5`,
    hit.suggestion_confidence === 'low' && 'low confidence',
    ...(hit.suggestion_flags ?? []).map(flagWords),
  ].filter(Boolean).join(' · ')
}

/** Whether Accept has something to turn into a decision: an include or exclude on a result nobody has decided. */
export const canAccept = (hit: Hit): boolean =>
  !hit.stage1_status && (hit.suggestion === 'include' || hit.suggestion === 'exclude')
