import type { Note } from '@/entities'

const READER = new Set(['human', 'llm_edited']) // an untouched AI summary is not the reader's, as on the server

/** True when the handout would hold something: the reader's summary, a nugget, an open problem or a typed link. */
export const hasHandout = (notes: Note[], typedLinks: number) =>
  typedLinks > 0 ||
  notes.some((n) => n.kind === 'nugget' || n.kind === 'future_work' || (n.kind === 'summary' && READER.has(n.provenance) && !!n.body.trim()))
