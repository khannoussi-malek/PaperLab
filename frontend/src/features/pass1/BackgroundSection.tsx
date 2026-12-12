import { Sparkles } from 'lucide-react'
import type { Paper, PlanMark } from '@/entities'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useReferences, useRefreshReferences } from '@/services/queries'
import { usePatchPlanItem, usePlan } from '@/services/queries/readingPlan'
import { canMark } from './pass1'
import { PointerLink } from '@/components/PointerLink'
import { useBackgroundRun } from './useBackgroundRun'

type Props = {
  paperId: string
  paper: Paper | undefined
  onShowReferences: () => void
}

const MARKS: { value: PlanMark; label: string }[] = [
  { value: 'known', label: 'known' },
  { value: 'look_up', label: 'look up' },
  { value: 'skip', label: 'skip' },
]

/** "What this paper assumes": the background the model lists for the paper, each concept marked known, look up or skip. */
export function BackgroundSection({ paperId, paper, onShowReferences }: Props) {
  const plan = usePlan(paperId)
  const patch = usePatchPlanItem(paperId)
  const refresh = useRefreshReferences(paperId)
  // The plan's flag is read once; while it says none, the cited list polls through a fetch, and its rows clear the line.
  const noRefs = plan.data?.has_references === false
  const refs = useReferences(paperId, 'cites', noRefs)
  const fetching = refresh.isPending || refs.data?.state === 'fetching'
  const showFetch = noRefs && !refs.data?.rows.length
  const run = useBackgroundRun(paperId)
  const items = (plan.data?.items ?? []).filter((item) => item.kind === 'background')
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">Concepts this paper takes for granted</span>
        <Button size="sm" variant="outline" disabled={run.status === 'running' || !canMark(paper)} onClick={() => void run.start()}>
          <Sparkles aria-hidden />
          {items.length > 0 ? 'List again' : 'List background'}
        </Button>
      </div>
      {run.status === 'running' && (
        <div role="status" className="flex items-center justify-between gap-2 text-sm">
          <span>Listing…</span>
          <Button size="sm" variant="outline" onClick={run.stop}>
            Stop
          </Button>
        </div>
      )}
      {run.status === 'confirm' && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>This paper&apos;s opening goes to {run.host}. List its background?</span>
          <div className="flex gap-1">
            <Button size="sm" onClick={() => void run.confirm()}>
              Send and list
            </Button>
            <Button size="sm" variant="ghost" onClick={run.stop}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {run.status === 'error' && run.problem && <p role="alert" className="text-sm text-destructive">{run.problem}</p>}
      {showFetch && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="text-muted-foreground">Pointers come from the paper&apos;s reference list.</span>
          <Button size="sm" variant="outline" disabled={fetching} onClick={() => refresh.mutate()}>
            {fetching ? 'Fetching references…' : 'Fetch references'}
          </Button>
        </div>
      )}
      {refresh.error && <p role="alert" className="text-sm text-destructive">References couldn&apos;t be fetched. Try again.</p>}
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col gap-1 text-sm">
            <span className="font-medium">{item.text}</span>
            <PointerLink item={item} onShowReferences={onShowReferences} />
            <RadioGroup
              aria-label={item.text}
              value={item.mark ?? ''}
              onValueChange={(mark) => patch.mutate({ itemId: item.id, body: { mark: mark as PlanMark } })}
              className="flex flex-row gap-3"
            >
              {MARKS.map((option) => {
                const id = `${item.id}-${option.value}`
                return (
                  <div key={option.value} className="flex items-center gap-1">
                    <RadioGroupItem id={id} value={option.value} />
                    <Label htmlFor={id} className="text-xs font-normal">
                      {option.label}
                    </Label>
                  </div>
                )
              })}
            </RadioGroup>
          </li>
        ))}
      </ul>
    </div>
  )
}
