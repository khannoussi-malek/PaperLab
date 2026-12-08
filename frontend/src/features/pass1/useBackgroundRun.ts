import { useQueryClient } from '@tanstack/react-query'
import { readingPlanApi } from '@/services/api/readingPlan'
import { invalidatePlan } from '@/services/queries/readingPlan'
import { REFUSALS, useStreamRun } from '@/lib/useStreamRun'

const BACKGROUND_REFUSALS = { ...REFUSALS, needs_full_text: "Background needs the paper's full text." }

/**
 * Lists a paper's background with the remembered chat model. Only `done` and `error` matter here; the streamed tokens
 * are not shown, the plan refetch shows the saved items.
 */
export function useBackgroundRun(paperId: string) {
  const client = useQueryClient()
  return useStreamRun({
    idle: {},
    send: (modelId, confirmRemote, signal) => readingPlanApi.runBackground(paperId, modelId, confirmRemote, signal),
    onEvent: (event) => {
      if (event === 'done') return 'done'
      if (event === 'error') return 'error'
    },
    refresh: () => void invalidatePlan(client, paperId),
    refusals: BACKGROUND_REFUSALS,
    stopped: 'Listing stopped before it finished.',
  })
}
