import type { Workspace } from '@/entities'

const KEY = 'paperlab-workspaces-opened'
const SHOWN = 6

/** When each workspace was last opened in this browser, by id (ms). */
export type Opened = Readonly<Record<string, number>>

/** Nothing opened when storage is blocked or holds something else. */
export function readOpened(): Opened {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return {}
    return Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, number] => typeof entry[1] === 'number'))
  } catch {
    return {}
  }
}

export function recordOpened(id: string, at = Date.now()): Opened {
  const opened = { ...readOpened(), [id]: at }
  try {
    localStorage.setItem(KEY, JSON.stringify(opened))
  } catch {
    /* storage blocked: not remembered after a reload, still right until then */
  }
  return opened
}

/**
 * The workspaces the sidebar shows without being asked: the current one and the last opened, a never-opened one counting
 * from when it was made. They keep the given order (by name), so opening a listed one moves nothing. A list only one
 * longer than that shows whole: the "All workspaces" row would take the place it saves.
 */
export function recentWorkspaces(all: Workspace[], opened: Opened, activeId: string | null): Workspace[] {
  if (all.length <= SHOWN + 1) return all
  const last = (workspace: Workspace) =>
    workspace.id === activeId ? Infinity : (opened[workspace.id] ?? Date.parse(workspace.created_at))
  const recent = new Set([...all].sort((a, b) => last(b) - last(a)).slice(0, SHOWN))
  return all.filter((workspace) => recent.has(workspace))
}
