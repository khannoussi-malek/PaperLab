import { useQueryClient } from '@tanstack/react-query'
import { fiveCsDraftApi } from '@/services/api/fiveCsDraft'
import { invalidateFiveCsDraft } from '@/services/queries/fiveCsDraft'
import { REFUSALS, useStreamRun } from '@/lib/useStreamRun'

const DRAFT_REFUSALS = { ...REFUSALS, no_kept_marks: 'Keep at least 3 marks to draft the five Cs.' }

/**
 * Drafts a paper's five Cs from its kept marks with the remembered chat model. Only `done` and `error` matter here; the
 * streamed tokens are not shown, the draft refetch shows the saved lines.
 */
export function useDraftRun(paperId: string) {
  const client = useQueryClient()
  return useStreamRun({
    idle: {},
    send: (modelId, confirmRemote, signal) => fiveCsDraftApi.run(paperId, modelId, confirmRemote, signal),
    onEvent: (event) => {
      if (event === 'done') return 'done'
      if (event === 'error') return 'error'
    },
    refresh: () => void invalidateFiveCsDraft(client, paperId),
    refusals: DRAFT_REFUSALS,
    stopped: 'The draft stopped before it finished.',
  })
}
