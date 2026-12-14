import { useSyncExternalStore, useCallback } from 'react'
import { readingSections, type Placed } from './readingSections'

/** Guided reading (spec §8): the Lens brief and the Evidence card wait until the paper's sections are ticked. */
export const GUIDED_KEY = 'paperlab.guidedReading'

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** Off unless the reader turned it on: only the exact value "on" counts. */
export function loadGuided(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  try {
    return storage?.getItem(GUIDED_KEY) === 'on'
  } catch {
    return false
  }
}

function saveGuided(storage: Store | undefined, on: boolean): void {
  try {
    storage?.setItem(GUIDED_KEY, on ? 'on' : 'off')
  } catch {
    // ponytail: blocked storage only loses the switch's memory; it still works for this page.
  }
}

export type Gate = { folded: false } | { folded: true; left: number }

type Section = Placed & { first_chunk_id: string; chunk_ids: string[] }

const OPEN: Gate = { folded: false }
const folded = (left: number): Gate => (left > 0 ? { folded: true, left } : OPEN)

/** The brief folds while a section the lens covers is unticked. Only sections that can be ticked count. */
export function briefGate(on: boolean, lensChunkIds: string[], sections: Section[], read: Set<string>): Gate {
  if (!on) return OPEN
  const inLens = new Set(lensChunkIds)
  const left = readingSections(sections).filter((s) => s.chunk_ids.some((id) => inLens.has(id)) && !read.has(s.first_chunk_id)).length
  return folded(left)
}

/** The Evidence card folds until every section to read is ticked, or the paper's summary note has a check. */
export function evidenceGate(on: boolean, sections: Section[], read: Set<string>, summaryChecked: boolean): Gate {
  if (!on || summaryChecked) return OPEN
  const left = readingSections(sections).filter((s) => !read.has(s.first_chunk_id)).length
  return folded(left)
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

/** The Guided reading switch, stored like the chat model pick. */
export function useGuidedReading(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => loadGuided(browserStore()))
  const set = useCallback((next: boolean) => {
    saveGuided(browserStore(), next)
    listeners.forEach((listener) => listener())
  }, [])
  return [on, set]
}
