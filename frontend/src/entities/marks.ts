import type { components } from './schema'

export type PaperMark = components['schemas']['MarkOut']
export type MarkCategory = PaperMark['category']
export type MarkState = PaperMark['state']
export type MarkPatch = components['schemas']['MarkPatch']
export type MarksOut = components['schemas']['MarksOut']
export type MarkSection = components['schemas']['MarkSection']

/** The run stream's SSE events (not in the OpenAPI schema: a stream has no response model). */
export type MarkProgress = { done: number; total: number; section_chunk_id: string; cut: boolean }
export type MarkRunDone = { kept: number; dropped: number }
