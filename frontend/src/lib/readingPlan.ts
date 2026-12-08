import type { PlanItem, PlanRef } from '@/entities'

export type Plan = { lookUps: PlanItem[]; questions: PlanItem[] }

/** The pass-2 plan: background look-ups and kept questions not ticked done, in the order the server gives. */
export function planOf(items: PlanItem[]): Plan {
  const open = items.filter((item) => !item.done)
  return {
    lookUps: open.filter((item) => item.kind === 'background' && item.mark === 'look_up'),
    questions: open.filter((item) => item.kind === 'question' && item.state === 'kept'),
  }
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "Your plan · 1 look-up · 2 questions", singular for one of each. */
export const planTitle = (plan: Plan): string =>
  `Your plan · ${count(plan.lookUps.length, 'look-up', 'look-ups')} · ${count(plan.questions.length, 'question', 'questions')}`

export type Pointer =
  | { kind: 'library'; paperId: string; label: string }
  | { kind: 'reference'; label: string; title: string }
  | { kind: 'none' }

/** "Vaswani 2017" for a reference: the first author's last name, then the year when known; the title stands in for no author. */
export function refLabel(ref: Pick<PlanRef, 'title' | 'year' | 'first_author'>): string {
  const words = ref.first_author?.trim().split(/\s+/) ?? []
  const who = words.at(-1) || ref.title
  return ref.year === null ? who : `${who} ${ref.year}`
}

/** Where an item points: its library copy, its reference (no copy yet), or nowhere. */
export function pointerOf(item: Pick<PlanItem, 'ref'>): Pointer {
  if (!item.ref) return { kind: 'none' }
  const label = refLabel(item.ref)
  if (item.ref.library_paper_id) return { kind: 'library', paperId: item.ref.library_paper_id, label }
  return { kind: 'reference', label, title: item.ref.title }
}
