import type { OutsidePick } from '@/entities'
import { ReferenceRow } from './ReferenceRow'

const WHY: Record<OutsidePick['why'], string> = {
  far: 'Well cited, far from your notes',
  random: 'Picked at random',
}

/** Works from below the page's cut, labelled: a spot-check against an echo chamber. Hidden when there are none. */
export function OutsideSection({ picks, workspaceId }: { picks: OutsidePick[]; workspaceId?: string }) {
  if (picks.length === 0) return null
  return (
    <section aria-labelledby="outside-heading" className="flex flex-col gap-2">
      <div>
        <h2 id="outside-heading" className="font-heading text-xl font-semibold">
          Outside your notes
        </h2>
        <p className="text-sm text-muted-foreground">
          Works only one of your papers links to, so your notes never ranked them. A spot-check against an echo chamber.
        </p>
      </div>
      <ul className="reference-list divide-y divide-glass-border rounded-xl border border-glass-border">
        {picks.map((pick) => (
          <ReferenceRow
            key={pick.reference.id}
            reference={pick.reference}
            direction="cites"
            workspaceId={workspaceId}
            label={WHY[pick.why]}
          />
        ))}
      </ul>
    </section>
  )
}
