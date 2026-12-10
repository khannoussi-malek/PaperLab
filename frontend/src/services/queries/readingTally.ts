import { useQuery } from '@tanstack/react-query'
import { readingTallyApi } from '@/services/api/readingTally'

/** A paper's tally, fetched fresh each time it is opened (staleTime 0, mounted only while open). */
export const useReadingTally = (paperId: string | undefined) =>
  useQuery({ queryKey: ['reading-tally', paperId ?? ''], queryFn: () => readingTallyApi.get(paperId!), enabled: !!paperId })
