import { useQuery, type QueryClient } from '@tanstack/react-query'
import { api } from '@/services/api'
import { keys } from './core'

/** A paper's history: its decisions, notes, workspace memberships and PDF arrivals. */
export const usePaperHistory = (paperId: string) =>
  useQuery({ queryKey: keys.paperHistory(paperId), queryFn: () => api.paperHistory(paperId) })

/** A search result's history; `enabled` keeps a closed fold from fetching. */
export const useHitHistory = (workspaceId: string, hitId: string, enabled: boolean) =>
  useQuery({ queryKey: keys.hitHistory(workspaceId, hitId), queryFn: () => api.hitHistory(workspaceId, hitId), enabled })

/** Every paper's history, for a change to a decision (a result's decision can change its paper's history too). */
export const refreshPaperHistories = (client: QueryClient) =>
  client.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'papers' && q.queryKey[2] === 'history' })

/** Every result's history in a workspace, after one of its decisions changes. */
export const refreshHitHistories = (client: QueryClient, workspaceId: string) =>
  client.invalidateQueries({ queryKey: keys.hitHistoryRoot(workspaceId) })
