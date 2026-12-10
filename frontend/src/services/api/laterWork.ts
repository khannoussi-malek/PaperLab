import { request } from '../http'
import type { LaterWork } from '@/entities'

/** Later works citing a paper that come close to the reader's open problems on it. */
export const laterWorkApi = {
  get: (paperId: string) => request<LaterWork[]>(`/api/papers/${paperId}/later-work`),
}
