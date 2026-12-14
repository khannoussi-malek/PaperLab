import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { keys, useScreeningState, useStartSuggestions, useStopSuggestions } from '@/services/queries'
import { errorText } from '@/features/search/schedule'

/** The workspace's AI suggestions: their state, start and stop. One hook, because the button sits in the results
 * toolbar while its progress and errors show on the line under it. */
export function useSuggestions(workspaceId: string) {
  const { data } = useScreeningState(workspaceId)
  const start = useStartSuggestions(workspaceId)
  const stop = useStopSuggestions(workspaceId)
  const client = useQueryClient()
  const status = data?.suggest_status
  const previous = useRef(status)
  useEffect(() => {
    if (previous.current && previous.current !== 'idle' && status === 'idle') {
      client.invalidateQueries({ queryKey: keys.searchHitsRoot(workspaceId) })
      client.invalidateQueries({ queryKey: keys.rankedHits(workspaceId) })
    }
    previous.current = status
  }, [status, client, workspaceId])

  return {
    data,
    running: !!data && data.suggest_status !== 'idle',
    starting: start.isPending,
    error: data?.suggest_error ?? (start.error && (errorText(start.error.message) ?? start.error.message)),
    unrated: data?.not_judged ?? 0,
    start: () => {
      if (!data) return
      const remote = data.model_is_local === false
      if (remote && !window.confirm(`Abstracts will be sent to ${data.model_host} and may cost money. Continue?`)) return
      start.mutate(remote)
    },
    stop: () => stop.mutate(),
  }
}

export type Suggestions = ReturnType<typeof useSuggestions>
