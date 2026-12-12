import { useSearchHits } from '@/services/queries'
import type { WorkspaceTab } from '@/router/route'

/** Search reads "50+" while more results to screen are still unloaded. */
type StepCounts = Partial<Record<Exclude<WorkspaceTab, 'search'>, number>> & { search?: number | string }

/** Badge counts for the tabs that have one: Search counts the results still to screen (saved searches' new finds among them). A paper saved without its PDF waits under Get PDFs
 * (`acquisition`), never as a pending verdict (`screening`). Same `useSearchHits` calls as ManualAcquisitionTab and
 * ScreeningTab, so React Query serves both from one cache. A count is left out while more pages remain, since
 * the true number isn't known yet; Search shows what it has, with a +. */
export function useStepCounts(workspaceId: string): StepCounts {
  const failed = useSearchHits(workspaceId, undefined, 'failed')
  const awaiting = useSearchHits(workspaceId, undefined, 'awaiting_pdf')
  const imported = useSearchHits(workspaceId, 'relevant', 'imported')
  const manual = useSearchHits(workspaceId, 'relevant', 'manual')
  const rows = (q: typeof failed) => q.data?.pages.flatMap((page) => page.items) ?? []
  const toReview = [...rows(imported), ...rows(manual)].filter((hit) => !hit.stage2_status).length
  const undecided = useSearchHits(workspaceId, 'undecided')
  const toScreen = rows(undecided).filter((hit) => !hit.stage1_status).length // a decision patches the cached row in place
  return {
    ...(toScreen > 0 ? { search: undecided.hasNextPage ? `${toScreen}+` : toScreen } : {}),
    ...(failed.data && awaiting.data && !failed.hasNextPage && !awaiting.hasNextPage
      ? { acquisition: rows(failed).length + rows(awaiting).length }
      : {}),
    ...(imported.data && manual.data && !imported.hasNextPage && !manual.hasNextPage ? { screening: toReview } : {}),
  }
}
