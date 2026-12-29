export type HitSort = 'best' | 'found' | 'ranked' | 'year' | 'ai'
const SORTS: readonly string[] = ['best', 'found', 'ranked', 'year', 'ai']
// Widened to `| undefined` on top of the brief's own alias: `browserStorage()` (features/notes/highlightColors)
// returns `ColorStorage | undefined`, not `| null`, and the two are structurally identical otherwise.
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'> | null | undefined

const key = (workspaceId: string) => `paperlab-hit-sort:${workspaceId}`

/** A per-viewer convenience (spec §3.4): a blocked or missing storage just means the default, best for this workspace
 * (M91). */
export function loadHitSort(storage: Storage, workspaceId: string): HitSort {
  try {
    const value = storage?.getItem(key(workspaceId))
    return value && SORTS.includes(value) ? (value as HitSort) : 'best'
  } catch {
    return 'best'
  }
}

export function saveHitSort(storage: Storage, workspaceId: string, sort: HitSort): void {
  try {
    storage?.setItem(key(workspaceId), sort)
  } catch {
    // Private window or blocked site data: the choice lasts this visit only.
  }
}
