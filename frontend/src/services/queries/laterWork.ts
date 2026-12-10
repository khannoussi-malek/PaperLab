import { useQuery } from '@tanstack/react-query'
import { laterWorkApi } from '@/services/api/laterWork'

/** A paper's open problems with close later work; refetched on mount, so a newly kept problem shows next visit. */
export const useLaterWork = (paperId: string | undefined) =>
  useQuery({ queryKey: ['later-work', paperId ?? ''], queryFn: () => laterWorkApi.get(paperId!), enabled: !!paperId })
