import { useCallback, useReducer } from 'react'

const read = (key: string): boolean | null => {
  try {
    const value = sessionStorage.getItem(key)
    return value === null ? null : value === '1'
  } catch {
    return null
  }
}

const store = (key: string, open: boolean) => {
  try {
    sessionStorage.setItem(key, open ? '1' : '0')
  } catch {
    // No storage (private mode): the fold keeps its default.
  }
}

/** A fold's open state, remembered per key for the browser session; `fallback` until the reader opens or closes it. */
export function useSessionFold(key: string, fallback: boolean, onOpen?: () => void): [boolean, (open: boolean) => void] {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  // A no-op when nothing changes: effects can call it freely, and the toggle event the browser fires for a fold we
  // opened ourselves isn't stored as the reader's choice.
  const set = useCallback((open: boolean) => {
    if ((read(key) ?? fallback) === open) return
    store(key, open)
    if (open) onOpen?.()
    rerender()
  }, [key, fallback, onOpen])
  return [read(key) ?? fallback, set]
}

/** Search setup and the three folds inside it, each remembered per workspace. */
export function useSearchSetupFolds(workspaceId: string, firstVisit: boolean) {
  const key = (name: string) => `paperlab:search-setup:${workspaceId}:${name}`
  // Opening a part means the reader is using the setup: it then stays open past the first visit, until they close it.
  const pinKey = key('setup')
  const pin = useCallback(() => store(pinKey, true), [pinKey])
  return {
    setup: useSessionFold(pinKey, firstVisit),
    saved: useSessionFold(key('saved'), false, pin),
    runs: useSessionFold(key('runs'), false, pin),
    criteria: useSessionFold(key('criteria'), false, pin),
  }
}

export type SearchSetupFolds = ReturnType<typeof useSearchSetupFolds>
