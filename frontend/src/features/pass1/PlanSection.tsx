import { useState } from 'react'
import type { PlanItem } from '@/entities'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { ApiError } from '@/services/api'
import { useAddQuestion, useDeletePlanItem, usePatchPlanItem, usePlan } from '@/services/queries/readingPlan'
import { planOf } from '@/lib/readingPlan'
import { PointerLink } from '@/components/PointerLink'

type Props = {
  paperId: string
  onShowReferences: () => void
}

/** The 422 codes an added question can get, as the reader reads them. */
const ADD_MESSAGES: Record<string, string> = {
  empty_question: 'Write a question first.',
  question_too_long: 'Keep it under 300 characters.',
  not_a_question: 'End it with a question mark.',
}

function addErrorText(error: Error | null): string | null {
  if (!error) return null
  return error instanceof ApiError ? (ADD_MESSAGES[error.code] ?? error.message) : error.message
}

/** "Your plan for pass 2": the look-ups, the kept questions to tick off, and the suggested questions to keep or drop. */
export function PlanSection({ paperId, onShowReferences }: Props) {
  const plan = usePlan(paperId)
  const patch = usePatchPlanItem(paperId)
  const remove = useDeletePlanItem(paperId)
  const add = useAddQuestion(paperId)
  const [text, setText] = useState('')
  const items: PlanItem[] = plan.data?.items ?? []
  const { lookUps, questions } = planOf(items)
  const suggested = items.filter((item) => item.kind === 'question' && item.state === 'suggested')
  return (
    <div className="flex flex-col gap-3 text-sm">
      {lookUps.length > 0 && (
        <ul aria-label="Look-ups" className="flex flex-col gap-1">
          {lookUps.map((item) => (
            <li key={item.id} className="flex flex-col gap-0.5">
              <span className="font-medium">{item.text}</span>
              <PointerLink item={item} onShowReferences={onShowReferences} />
            </li>
          ))}
        </ul>
      )}
      {questions.length > 0 && (
        <ul aria-label="Kept questions" className="flex flex-col gap-1">
          {questions.map((item) => (
            <li key={item.id} className="flex items-center gap-2">
              <Checkbox
                aria-label={`Done: ${item.text}`}
                checked={false}
                onCheckedChange={() => patch.mutate({ itemId: item.id, body: { done: true } })}
              />
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      )}
      {suggested.length > 0 && (
        <ul aria-label="Suggested questions" className="flex flex-col gap-1">
          {suggested.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-2">
              <span>{item.text}</span>
              <span className="flex shrink-0 gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Keep: ${item.text}`}
                  onClick={() => patch.mutate({ itemId: item.id, body: { state: 'kept' } })}
                >
                  Keep
                </Button>
                <Button size="sm" variant="ghost" aria-label={`Drop: ${item.text}`} onClick={() => remove.mutate(item.id)}>
                  Drop
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-col gap-1"
        onSubmit={(event) => {
          event.preventDefault()
          add.mutate(text, { onSuccess: () => setText('') })
        }}
      >
        <div className="flex gap-2">
          <Input aria-label="Add a question" value={text} onChange={(event) => setText(event.target.value)} />
          <Button type="submit" size="sm" variant="outline" disabled={add.isPending}>
            Add
          </Button>
        </div>
        {addErrorText(add.error) && <p role="alert" className="text-xs text-destructive">{addErrorText(add.error)}</p>}
      </form>
    </div>
  )
}
