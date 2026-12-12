import type { Paper, PaperMark, Section } from '@/entities'

/** Why the First pass tab has no marks to show (or what marks are, before the first run), or null once marks exist. */
export function pass1EmptyState(paper: Pick<Paper, 'has_pdf' | 'status'> | undefined, marksCount: number): string | null {
  if (marksCount > 0) return null
  if (paper?.has_pdf === false) return "Marks need the paper's full text."
  if (paper?.status === 'failed') return "This paper couldn't be processed, so it can't be marked."
  if (paper && paper.status !== 'ready') return 'This paper is still processing.'
  return MARKS_INTRO
}

export const MARKS_INTRO =
  "Marks point out the paper's research question, claims, evidence and assumptions, sentence by sentence. Keep or drop each one as you check it."

export { canMark } from '@/entities/passes'

export const toCheckCount = (marks: PaperMark[]): number => marks.filter((mark) => mark.state === 'suggested').length

/** The next mark still to check after `fromId`, wrapping round; null when no other mark is left to check. */
export function nextToCheck(marks: PaperMark[], fromId: string): string | null {
  const at = marks.findIndex((mark) => mark.id === fromId)
  const ahead = [...marks.slice(at + 1), ...marks.slice(0, Math.max(at, 0))]
  return ahead.find((mark) => mark.state === 'suggested' && mark.id !== fromId)?.id ?? null
}

export type MarkFilter = 'all' | 'check' | 'kept'

export function filterMarks(marks: PaperMark[], filter: MarkFilter): PaperMark[] {
  if (filter === 'all') return marks
  const wanted = filter === 'check' ? 'suggested' : 'kept'
  return marks.filter((mark) => mark.state === wanted)
}

/** "AI · suggested", "AI · kept by you" or "AI · recoloured by you" (a recolour wins: it is the reader's own act). */
export function provenanceLine(mark: Pick<PaperMark, 'state' | 'recoloured'>): string {
  if (mark.recoloured) return 'AI · recoloured by you'
  return mark.state === 'kept' ? 'AI · kept by you' : 'AI · suggested'
}

export type MarkGroup = { key: string; title: string; cut: boolean; marks: PaperMark[] }

const sectionTitle = (section: Pick<Section, 'title'>): string => section.title ?? 'Before the first heading'

/** Where a mark starts on the page: its first rect's top, then its left (PDF points, y grows downward). */
const startOf = (mark: PaperMark): [number, number, number] => {
  const [x0 = 0, y0 = 0] = (mark.bbox as number[][])[0] ?? []
  return [mark.page, y0, x0]
}
/** Reading order within a section, so the list never depends on the order the model returned them. */
const byPosition = (a: PaperMark, b: PaperMark) => {
  const [pa, ya, xa] = startOf(a)
  const [pb, yb, xb] = startOf(b)
  return pa - pb || ya - yb || xa - xb
}

/** Marks grouped by section, in the paper's reading order; back matter is never marked. A mark with no known section goes last. */
export function groupBySection(marks: PaperMark[], sections: Section[], cuts: { chunk_id: string; cut: boolean }[]): MarkGroup[] {
  const cutOf = (key: string) => cuts.find((c) => c.chunk_id === key)?.cut ?? false
  const known = sections.filter((s) => s.role !== 'back' && marks.some((m) => m.section_chunk_id === s.first_chunk_id))
  const groups: MarkGroup[] = known.map((s) => ({
    key: s.first_chunk_id,
    title: sectionTitle(s),
    cut: cutOf(s.first_chunk_id),
    marks: marks.filter((m) => m.section_chunk_id === s.first_chunk_id).sort(byPosition),
  }))
  const knownIds = new Set(known.map((s) => s.first_chunk_id))
  const orphans = marks.filter((m) => !knownIds.has(m.section_chunk_id)).sort(byPosition)
  return orphans.length > 0 ? [...groups, { key: 'other', title: 'Other sections', cut: false, marks: orphans }] : groups
}

/** Focuses a mark's row, if it is in the list. */
export function focusRow(list: HTMLElement | null, markId: string | null): void {
  if (markId) list?.querySelector<HTMLElement>(`[data-mark-id="${markId}"]`)?.focus()
}

/** How far above or below a mark's rect bottom edge a click still hits its underline, in PDF points. */
const UNDERLINE_BAND_PT = 2

/**
 * The mark whose underline is under a point of a page, or null. Underlines sit under the text layer, like note highlights
 * (see features/reader/hitTest.ts), so a click is resolved by position. Only a thin band on each rect's bottom edge
 * counts, so a click in the middle of a marked line still starts a text selection.
 */
export function markAt(marks: PaperMark[], page: number, [x, y]: [number, number]): PaperMark | null {
  const hits = ([x0, , x1, y1]: number[]) => x >= x0 && x <= x1 && Math.abs(y - y1) <= UNDERLINE_BAND_PT
  return marks.find((mark) => mark.page === page && (mark.bbox as number[][]).some(hits)) ?? null
}
