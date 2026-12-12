import { useCallback, useState } from 'react'
import { Button } from '@/components/ui/button'

export type ViewKind = 'navigate' | 'tree' | 'radial' | 'map' | 'outline'
const VIEWS: [ViewKind, string][] = [['navigate', 'Navigate'], ['tree', 'Tree'], ['radial', 'Radial'], ['map', 'Map'], ['outline', 'Outline']]
const keyFor = (workspaceId: string) => `snowball-tree-view:${workspaceId}`

function read(workspaceId: string): ViewKind {
  try {
    const v = localStorage.getItem(keyFor(workspaceId))
    return VIEWS.some(([k]) => k === v) ? (v as ViewKind) : 'navigate'
  } catch {
    return 'navigate'
  }
}

/** The chosen view, remembered per workspace; storage that fails just means Navigate next time. */
export function useStoredView(workspaceId: string) {
  const [view, setView] = useState(() => read(workspaceId))
  const choose = useCallback((next: ViewKind) => {
    setView(next)
    try { localStorage.setItem(keyFor(workspaceId), next) } catch { /* ponytail: not remembered, still switches */ }
  }, [workspaceId])
  return [view, choose] as const
}

export function ViewSwitch({ value, onChange }: { value: ViewKind; onChange: (v: ViewKind) => void }) {
  return (
    <div role="group" aria-label="View" className="flex w-fit gap-0.5 rounded-md border p-0.5">
      {VIEWS.map(([k, label]) => (
        // a neutral fill for the chosen view: primary is kept for actions
        <Button key={k} type="button" size="sm" className="h-7" variant={value === k ? 'secondary' : 'ghost'} aria-pressed={value === k} onClick={() => onChange(k)}>
          {label}
        </Button>
      ))}
    </div>
  )
}
