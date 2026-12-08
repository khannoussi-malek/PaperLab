import { useQueryClient } from '@tanstack/react-query'
import { openProblemsApi } from '@/services/api/openProblems'
import { invalidateOpenProblems } from '@/services/queries/openProblems'
import { REFUSALS, useStreamRun } from '@/lib/useStreamRun'

export const NOTHING_TO_DRAFT = 'Keep a nugget, or run a rebuild check that finds Not challenged or Missing lines, to draft open problems.'

/** Drafts a paper's open problems with the remembered chat model. The draft refetch shows the saved lines. */
export function useOpenProblemsRun(paperId: string) {
  const client = useQueryClient()
  return useStreamRun({
    idle: {},
    send: (modelId, confirmRemote, signal) => openProblemsApi.run(paperId, modelId, confirmRemote, signal),
    onEvent: (event) => {
      if (event === 'done') return 'done'
      if (event === 'error') return 'error'
    },
    refresh: () => void invalidateOpenProblems(client, paperId),
    refusals: { ...REFUSALS, nothing_to_draft: NOTHING_TO_DRAFT },
    stopped: 'The draft stopped before it finished.',
  })
}
