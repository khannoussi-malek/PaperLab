import { request, sendJson } from '../http'
import type { LinkCandidate, LinksDraft, TypedLink } from '@/entities'

const base = (paperId: string) => `/api/papers/${paperId}/links`
const lineUrl = (paperId: string, outputId: string, index: number, action: 'keep' | 'drop') =>
  `${base(paperId)}/draft/${outputId}/lines/${index}/${action}`

/** Typed links between a paper and another of the reader's: a namespace, as the nuggets draft's. */
export const linksDraftApi = {
  /** Papers this one can be compared with: linked ones first, then ones sharing a workspace. */
  candidates: (paperId: string) => request<LinkCandidate[]>(`${base(paperId)}/candidates`),
  /** The paper's newest links draft, or null when none was made yet. */
  get: (paperId: string) => request<LinksDraft | null>(`${base(paperId)}/draft`),
  /** Keeps one line as the pair's typed link. A pair that already has one answers 409 `link_exists`. */
  keep: (paperId: string, outputId: string, index: number) => request<unknown>(lineUrl(paperId, outputId, index, 'keep'), { method: 'POST' }),
  /** Hides one line for good. */
  drop: (paperId: string, outputId: string, index: number) => request<void>(lineUrl(paperId, outputId, index, 'drop'), { method: 'POST' }),
  /** This paper's typed links, told from its side. */
  typed: (paperId: string) => request<TypedLink[]>(`${base(paperId)}/typed`),
  /** The raw response, as nuggetsApi.run: on success its body is the draft's SSE stream. */
  run: (paperId: string, otherId: string, modelId: string | null, confirmRemote: boolean, signal?: AbortSignal) =>
    fetch(`${base(paperId)}/draft/${otherId}`, { ...sendJson('POST', { model_id: modelId, confirm_remote: confirmRemote }), signal }),
}
