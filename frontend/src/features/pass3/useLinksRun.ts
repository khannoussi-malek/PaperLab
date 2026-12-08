import { useQueryClient } from '@tanstack/react-query'
import { linksDraftApi } from '@/services/api/linksDraft'
import { invalidateLinksDraft } from '@/services/queries/linksDraft'
import { REFUSALS, useStreamRun } from '@/lib/useStreamRun'

/** Compares a paper with another of the reader's with the remembered chat model. The draft refetch shows the saved lines. */
export function useLinksRun(paperId: string, otherId: string) {
  const client = useQueryClient()
  return useStreamRun({
    idle: {},
    send: (modelId, confirmRemote, signal) => linksDraftApi.run(paperId, otherId, modelId, confirmRemote, signal),
    onEvent: (event) => {
      if (event === 'done') return 'done'
      if (event === 'error') return 'error'
    },
    refresh: () => void invalidateLinksDraft(client, paperId),
    refusals: { ...REFUSALS, paper_not_ready: 'One of the two papers is still processing.' },
    stopped: 'The comparison stopped before it finished.',
  })
}
