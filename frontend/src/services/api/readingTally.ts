import { request } from '../http'
import type { ReadingTally } from '@/entities'

/** Quiz, highlight and draft counts for one paper. */
export const readingTallyApi = {
  get: (paperId: string) => request<ReadingTally>(`/api/papers/${paperId}/reading-tally`),
}
