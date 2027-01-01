import { request } from '../http'
import type { HistoryItem } from '@/entities'

export const historyApi = {
  paperHistory: (paperId: string) => request<HistoryItem[]>(`/api/papers/${paperId}/history`),
  hitHistory: (workspaceId: string, hitId: string) =>
    request<HistoryItem[]>(`/api/workspaces/${workspaceId}/search/hits/${hitId}/history`),
}
