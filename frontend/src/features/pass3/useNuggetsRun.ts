import { useQueryClient } from '@tanstack/react-query'
import { nuggetsApi } from '@/services/api/nuggets'
import { invalidateNuggets } from '@/services/queries/nuggets'
import { REFUSALS, useStreamRun } from '../pass1/useStreamRun'

export const NUGGET_REFUSALS = { ...REFUSALS, no_kept_marks: 'Keep at least 3 marks in First pass to suggest nuggets.' }

/** Suggests a paper's nuggets from its kept marks with the remembered chat model. The draft refetch shows the saved lines. */
export function useNuggetsRun(paperId: string) {
  const client = useQueryClient()
  return useStreamRun({
    idle: {},
    send: (modelId, confirmRemote, signal) => nuggetsApi.run(paperId, modelId, confirmRemote, signal),
    onEvent: (event) => {
      if (event === 'done') return 'done'
      if (event === 'error') return 'error'
    },
    refresh: () => void invalidateNuggets(client, paperId),
    refusals: NUGGET_REFUSALS,
    stopped: 'The suggestion stopped before it finished.',
  })
}
