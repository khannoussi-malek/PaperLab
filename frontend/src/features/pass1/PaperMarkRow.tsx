import { ChevronDown, Sparkles } from 'lucide-react'
import { useState, type KeyboardEvent } from 'react'
import type { MarkCategory, PaperMark } from '@/entities'
import { chosen } from '@/components/glass'
import { Button } from '@/components/ui/button'
import { MARK_SET, markColor, markLabel } from './markSet'
import { provenanceLine } from './pass1'

type Props = {
  mark: PaperMark
  onKeep: () => void
  onDrop: () => void
  onRecolour: (category: MarkCategory) => void
  onJump: () => void
  /** Keyboard keys on the focused row: K keep, D drop, 1 to 4 recolour. */
  onKey: (key: 'keep' | 'drop' | MarkCategory) => void
}

const KEY_CATEGORY = MARK_SET.map((entry) => entry.key)

/** One mark: its colour bar and label, the quote (click jumps to it), its provenance, and the keep, drop and recolour controls. */
export function PaperMarkRow({ mark, onKeep, onDrop, onRecolour, onJump, onKey }: Props) {
  const [recolouring, setRecolouring] = useState(false)
  const handleKey = (event: KeyboardEvent<HTMLLIElement>) => {
    if (event.target !== event.currentTarget) return
    const key = event.key.toLowerCase()
    const digit = Number(key) - 1
    if (key === 'k') onKey('keep')
    else if (key === 'd') onKey('drop')
    else if (Number.isInteger(digit) && digit >= 0 && digit < KEY_CATEGORY.length) onKey(KEY_CATEGORY[digit])
    else return
    event.preventDefault()
  }
  return (
    <li data-mark-id={mark.id} tabIndex={0} onKeyDown={handleKey} className="flex gap-2 rounded-md border border-border p-2 outline-primary focus-visible:outline-2">
      <span aria-hidden className="w-1 shrink-0 rounded-full" style={{ background: markColor(mark.category) }} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-xs font-medium">{markLabel(mark.category)}</p>
        <button type="button" onClick={onJump} className="text-left text-sm italic hover:underline">
          “{mark.quote}”
        </button>
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Sparkles aria-hidden className="size-3 text-provenance-llm" />
          {provenanceLine(mark)}
        </p>
        <div className="mt-1 flex flex-wrap gap-1">
          <Button size="sm" variant="outline" disabled={mark.state === 'kept'} onClick={onKeep}>
            Keep
          </Button>
          <Button size="sm" variant="outline" onClick={onDrop}>
            Drop
          </Button>
          <Button size="sm" variant="ghost" aria-expanded={recolouring} onClick={() => setRecolouring((open) => !open)}>
            Recolour
            <ChevronDown aria-hidden />
          </Button>
        </div>
        {recolouring && (
          <div role="group" aria-label="Recolour" className="flex flex-wrap gap-1">
            {MARK_SET.map((entry) => (
              <Button
                key={entry.key}
                size="sm"
                variant="ghost"
                className={chosen}
                aria-pressed={entry.key === mark.category}
                onClick={() => {
                  onRecolour(entry.key)
                  setRecolouring(false)
                }}
              >
                {entry.label}
              </Button>
            ))}
          </div>
        )}
      </div>
    </li>
  )
}
