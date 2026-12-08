import { useCallback, useSyncExternalStore } from 'react'

/** The "Show marks on the PDF" switch: on unless the reader turned it off. Stored like the Guided reading switch. */
export const MARKS_LAYER_KEY = 'paperlab.marksLayer'

type Store = Pick<Storage, 'getItem' | 'setItem'>

export function loadMarksLayer(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  try {
    return storage?.getItem(MARKS_LAYER_KEY) !== 'off'
  } catch {
    return true
  }
}

function browserStore(): Store | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

// Every mounted reader of the switch hears a change made by any of them, on this page and in other tabs.
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function useMarksLayer(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => loadMarksLayer(browserStore()))
  const set = useCallback((next: boolean) => {
    try {
      browserStore()?.setItem(MARKS_LAYER_KEY, next ? 'on' : 'off')
    } catch {
      // ponytail: blocked storage only loses the switch's memory; it still works for this page.
    }
    listeners.forEach((listener) => listener())
  }, [])
  return [on, set]
}
