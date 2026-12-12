import { ListChecks } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { browserStorage } from '@/components/highlightColors'
import type { Paper } from '@/entities'
import { isReady } from '@/features/triage/queue'
import { closeSession } from '@/features/triage/sessionId'

export type PaperView = 'list' | 'deck' | 'triage'
const LOOKS = [
  { view: 'list', label: 'List' },
  { view: 'deck', label: 'Deck' },
] as const

/** Triage is a deliberate visit, never a reopened state: only these two come back from storage. */
const RESTORED: readonly PaperView[] = ['list', 'deck']

/**
 * The page's view, remembered under `key`; storage that fails or holds junk (or a stored triage) falls back to the list. Leaving triage ends
 * the `triageScope` session. `exitTriage` goes back to the list and returns focus to the Triage switch button.
 */
export function usePaperView(key: string, triageScope?: string): [PaperView, (view: PaperView) => void, () => void] {
  const [view, setView] = useState<PaperView>(() => {
    try {
      const stored = browserStorage()?.getItem(key)
      return RESTORED.find((v) => v === stored) ?? 'list'
    } catch {
      return 'list'
    }
  })
  function choose(next: PaperView) {
    if (view === 'triage' && next !== 'triage' && triageScope) closeSession(triageScope)
    setView(next)
    try {
      browserStorage()?.setItem(key, next)
    } catch {
      // ponytail: an unwritable store only means the choice is forgotten on reload
    }
  }
  function exitTriage() {
    choose('list')
    queueMicrotask(() => document.querySelector<HTMLElement>('[data-view-switch="triage"]')?.focus())
  }
  return [view, choose, exitTriage]
}

/** List / Deck as a toggle, then "Sort papers (N)" on its own: the triage desk, N the papers still undecided there. */
export function ViewSwitch({ view, onChange, papers = [] }: { view: PaperView; onChange: (view: PaperView) => void; papers?: readonly Paper[] }) {
  const undecided = papers.filter((p) => p.triage === null && isReady(p)).length
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Show papers as" className="flex gap-1">
        {LOOKS.map(({ view: v, label }) => (
          <Button key={v} data-view-switch={v} size="sm" variant={view === v ? 'secondary' : 'ghost'} aria-pressed={view === v} onClick={() => onChange(v)}>
            {label}
          </Button>
        ))}
      </div>
      {/* Set apart from List / Deck: sorting is a task, not a third way of showing the list. */}
      <div aria-hidden className="mx-1 h-5 w-px bg-border" />
      <Button data-view-switch="triage" size="sm" variant={view === 'triage' ? 'secondary' : 'outline'} aria-pressed={view === 'triage'} onClick={() => onChange('triage')}>
        <ListChecks aria-hidden />
        {undecided ? `Sort papers (${undecided})` : 'Sort papers'}
      </Button>
    </div>
  )
}
