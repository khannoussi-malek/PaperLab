import type { PlanItem } from '@/entities'
import { Button } from '@/components/ui/button'
import { readerHref } from '@/router/route'
import { pointerOf } from '@/lib/readingPlan'

type Props = {
  item: Pick<PlanItem, 'ref'>
  /** Opens the References tab, where a reference without a library copy is listed. */
  onShowReferences: () => void
}

/** A concept's source: a link to its library copy, a button to its reference, or plain "no source found". */
export function PointerLink({ item, onShowReferences }: Props) {
  const pointer = pointerOf(item)
  if (pointer.kind === 'none') return <span className="text-xs text-muted-foreground">no source found</span>
  if (pointer.kind === 'library') {
    return (
      <span className="text-xs text-muted-foreground">
        {pointer.label} ·{' '}
        <a href={readerHref(pointer.paperId)} className="underline">
          In library
        </a>
      </span>
    )
  }
  return (
    <Button variant="link" size="sm" className="h-auto p-0 text-xs" title="cited by this paper" onClick={onShowReferences}>
      {pointer.label}
    </Button>
  )
}
