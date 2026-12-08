import type { Note } from '@/entities'

/** True when the handout would hold something: the reader's summary, a nugget, an open problem or a typed link. */
export const hasHandout = (notes: Note[], typedLinks: number) =>
  typedLinks > 0 ||
  notes.some((n) => n.kind === 'nugget' || n.kind === 'future_work' || (n.kind === 'summary' && n.provenance !== 'llm'))
