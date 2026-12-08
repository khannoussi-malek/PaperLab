import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { planOf, planTitle } from '@/lib/readingPlan'
import { PointerLink } from '@/components/PointerLink'
import { usePatchPlanItem, usePlan } from '@/services/queries/readingPlan'

type Props = {
  paperId: string
  /** Puts the question in Chat's input, unsent. */
  onAskYourOwn: (text: string) => void
  onShowReferences: () => void
}

/** The pass-2 plan in the Quiz tab: look-ups and kept questions still open, each ticked done when read or asked. Hidden when none are open. */
export function QuizPlanBox({ paperId, onAskYourOwn, onShowReferences }: Props) {
  const plan = usePlan(paperId)
  const patch = usePatchPlanItem(paperId)
  const open = planOf(plan.data?.items ?? [])
  if (open.lookUps.length === 0 && open.questions.length === 0) return null
  const tick = (itemId: string) => patch.mutate({ itemId, body: { done: true } })
  return (
    <section aria-label="Your plan" className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <h3 className="font-medium">{planTitle(open)}</h3>
      {open.lookUps.length > 0 && (
        <ul aria-label="Look-ups to read" className="flex flex-col gap-1.5">
          {open.lookUps.map((item) => (
            <li key={item.id} className="flex items-start gap-2">
              <Checkbox aria-label={`Done: ${item.text}`} checked={false} onCheckedChange={() => tick(item.id)} />
              <span className="flex flex-col">
                <span>{item.text}</span>
                <PointerLink item={item} onShowReferences={onShowReferences} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {open.questions.length > 0 && (
        <ul aria-label="Questions to ask" className="flex flex-col gap-1.5">
          {open.questions.map((item) => (
            <li key={item.id} className="flex items-center gap-2">
              <Checkbox aria-label={`Done: ${item.text}`} checked={false} onCheckedChange={() => tick(item.id)} />
              <span className="flex-1">{item.text}</span>
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-0 text-xs"
                aria-label={`Ask: ${item.text}`}
                onClick={() => onAskYourOwn(item.text)}
              >
                Ask ↗
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
