import { useCallback, useReducer } from 'react'

const read = (key: string): boolean | null => {
  try {
    const value = sessionStorage.getItem(key)
    return value === null ? null : value === '1'
  } catch {
    return null
  }
}

/** A fold's open state, remembered per key for the browser session; `fallback` until the reader opens or closes it. */
export function useSessionFold(key: string, fallback: boolean): [boolean, (open: boolean) => void] {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  // A no-op when nothing changes: effects can call it freely, and the toggle event the browser fires for a fold we
  // opened ourselves isn't stored as the reader's choice.
  const set = useCallback((open: boolean) => {
    if ((read(key) ?? fallback) === open) return
    try {
      sessionStorage.setItem(key, open ? '1' : '0')
    } catch {
      // ponytail: private mode without storage just forgets the fold on reload
    }
    rerender()
  }, [key, fallback])
  return [read(key) ?? fallback, set]
}

/** Search setup and the three folds inside it, each remembered per workspace. */
export function useSearchSetupFolds(workspaceId: string, firstVisit: boolean) {
  const key = (name: string) => `paperlab:search-setup:${workspaceId}:${name}`
  return {
    setup: useSessionFold(key('setup'), firstVisit),
    saved: useSessionFold(key('saved'), false),
    runs: useSessionFold(key('runs'), false),
    criteria: useSessionFold(key('criteria'), false),
  }
}

export type SearchSetupFolds = ReturnType<typeof useSearchSetupFolds>
