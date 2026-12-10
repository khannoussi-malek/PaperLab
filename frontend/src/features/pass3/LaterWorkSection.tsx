import type { LaterWorkRef } from '@/entities'
import { pageLink } from '@/entities/candidateMeta'
import { noteHref } from '@/router/route'
import { useLaterWork } from '@/services/queries/laterWork'

const HELP = 'Later papers citing this one whose titles come close to your open problems. Close, not confirmed: read them to see.'

const label = (work: LaterWorkRef) => (work.year ? `${work.title} (${work.year})` : work.title)

function Work({ work }: { work: LaterWorkRef }) {
  const href = pageLink(work)
  return (
    <li className="text-sm">
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
          {label(work)}
        </a>
      ) : (
        label(work)
      )}
    </li>
  )
}

/** "Someone may have worked on this": the reader's open problems on this paper, each with the close citing works. Hidden
 * when there are none. */
export function LaterWorkSection({ paperId }: { paperId: string }) {
  const { data } = useLaterWork(paperId)
  if (!data || data.length === 0) return null
  return (
    <section aria-labelledby="later-work-heading" className="flex flex-col gap-2">
      <h3 id="later-work-heading" className="text-sm font-semibold">
        Someone may have worked on this
      </h3>
      <p className="text-sm text-muted-foreground">{HELP}</p>
      <ul className="flex flex-col gap-3">
        {data.map((item) => (
          <li key={item.note_id} className="flex flex-col gap-1">
            <a href={noteHref(paperId, item.note_id)} className="text-sm font-medium underline-offset-2 hover:underline">
              {item.text}
            </a>
            <ul className="flex flex-col gap-1 pl-3">
              {item.works.map((work) => (
                <Work key={work.id} work={work} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  )
}
