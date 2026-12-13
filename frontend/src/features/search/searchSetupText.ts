import type { SavedSearch, ScreeningState } from '@/entities'

/** The server refuses a suggestion run with only exclusion criteria, so either of these two makes the criteria "set". */
export const criteriaSet = (data: Pick<ScreeningState, 'research_question' | 'inclusion_criteria'>) =>
  Boolean(data.research_question || data.inclusion_criteria)

/** New results the saved searches found that the reader hasn't looked at yet. */
export const newResults = (rows: readonly SavedSearch[]) => rows.reduce((sum, s) => sum + s.new_hits, 0)

export const newResultsText = (count: number) => `${count} new ${count === 1 ? 'result' : 'results'}`
