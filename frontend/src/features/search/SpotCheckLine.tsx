import type { SpotCheck } from '@/entities'
import { Button } from '@/components/ui/button'

const SAMPLE = 5 // the server's sample size; fewer when fewer are left

/** A few random picks from what the ranking left, offered once it hints that screening may be done. It reports what
 * the reader decided and nothing more: five papers are no estimate. */
export function SpotCheckLine({
  check,
  left,
  pending,
  onStart,
  onLeave,
}: {
  check?: SpotCheck
  /** Results still undecided in the whole workspace. */
  left: number
  pending: boolean
  onStart: () => void
  onLeave: () => void
}) {
  const next = Math.min(SAMPLE, left)
  const start = (label: string) =>
    next > 0 && (
      <Button type="button" size="xs" variant="outline" disabled={pending} onClick={onStart}>{label}</Button>
    )
  if (!check) return start(`Check ${next} at random`)
  const done = check.checked >= check.size
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <p role="status">{done ? resultText(check, left) : progressText(check)}</p>
      {done && check.relevant === 0 && start(`Check ${next} more`)}
      <Button type="button" size="xs" variant="ghost" onClick={onLeave}>Back to the ranking</Button>
    </div>
  )
}

const progressText = ({ size, checked }: SpotCheck) =>
  `Spot-check: ${size} ${size === 1 ? 'paper' : 'papers'} picked at random from those left. ${checked} of ${size} checked.`

function resultText({ size, relevant }: SpotCheck, left: number) {
  if (size === 0) return 'Nothing is left to screen.'
  const found = size === 1
    ? `That paper ${relevant ? 'looked' : "didn't look"} relevant`
    : `${relevant || 'None'} of the ${size} looked relevant`
  if (left === 0) return `${found}. Nothing is left to screen.`
  return relevant > 0 ? `${found}: keep screening.` : `${found}. A small sample, so it can't rule out a miss.`
}
