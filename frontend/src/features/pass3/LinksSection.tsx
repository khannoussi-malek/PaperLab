import { Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import type { LinkDraftLine, Paper, TypedLink } from '@/entities'
import { Button } from '@/components/ui/button'
import { isConflict } from '@/services/api'
import { useDropLink, useKeepLink, useLinkCandidates, useLinksDraft, useTypedLinks } from '@/services/queries/linksDraft'
import { useLinksRun } from './useLinksRun'

type Props = {
  paperId: string
  paper: Paper | undefined
}

const KIND_WORD: Record<LinkDraftLine['kind'], string> = { agrees: 'Agrees', extends: 'Extends', contradicts: 'Contradicts' }
const HELP = 'How this paper stands next to another of yours. Each link shows a quote from both papers; keep only the ones that hold.'
const NO_CANDIDATES = "Add another paper to one of this paper's workspaces, or link one in the Graph, to compare."
const NOTHING_LEFT = 'No new links in this comparison. Compare again, or with another paper.'
const LINK_EXISTS = 'These papers already have a typed link, under Kept links. Remove it in the Graph to keep this one.'
const KEEP_FAILED = "The link couldn't be kept. Try again."
const DROP_FAILED = "The link couldn't be dropped. Try again."
const OTHER_PAPER = 'The other paper'
const LOAD_FAILED = "Your papers to compare with couldn't be loaded. Try again later."

/** "Compare with your papers": the AI compares this paper with another of the reader's; each typed link is kept or dropped after its quotes. */
export function LinksSection({ paperId, paper }: Props) {
  const candidates = useLinkCandidates(paperId)
  const draft = useLinksDraft(paperId)
  const typed = useTypedLinks(paperId)
  const keep = useKeepLink(paperId)
  const drop = useDropLink(paperId)
  const current = draft.data ?? null
  const options = candidates.data ?? []
  const [picked, setPicked] = useState('')
  // a picked paper that left the list (unshared, deleted) falls back, so Compare runs on the paper the select shows
  const listed = (id: string | undefined) => !!id && options.some((c) => c.id === id)
  const other = (listed(picked) ? picked : listed(current?.other_id) ? current!.other_id : options[0]?.id) || ''
  const run = useLinksRun(paperId, other)
  const shown = current ? current.lines.filter((line) => line.state !== 'dropped') : []
  const offered = shown.filter((line) => line.state === 'offered')
  const otherTitle = current?.other_title ?? OTHER_PAPER
  const failed = keep.error ? (isConflict(keep.error, 'link_exists') ? LINK_EXISTS : KEEP_FAILED) : drop.error ? DROP_FAILED : null
  // a kept or dropped row loses its buttons, so focus lands on the heading once the action succeeds
  const heading = useRef<HTMLHeadingElement>(null)
  const focusHeading = { onSuccess: () => heading.current?.focus() }
  // only the newest action's failure shows: starting one clears the other's
  const onKeep = (index: number) => {
    if (!current) return
    drop.reset()
    keep.mutate({ outputId: current.output_id, index }, focusHeading)
  }
  const onDrop = (index: number) => {
    if (!current) return
    keep.reset()
    drop.mutate({ outputId: current.output_id, index }, focusHeading)
  }

  return (
    <section aria-labelledby="links-heading" className="flex flex-col gap-2">
      <h3 id="links-heading" ref={heading} tabIndex={-1} className="text-sm font-semibold outline-none">Compare with your papers</h3>
      <p className="text-sm text-muted-foreground">{HELP}</p>
      {candidates.isError && <p role="alert" className="text-sm text-destructive">{LOAD_FAILED}</p>}
      {candidates.data && options.length === 0 ? (
        <p className="text-sm text-muted-foreground">{NO_CANDIDATES}</p>
      ) : (
        <div className="flex items-end gap-2">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
            Other paper
            <select className="rounded border bg-background px-2 py-1" value={other} onChange={(event) => setPicked(event.target.value)}>
              {options.map((c) => (
                <option key={c.id} value={c.id}>{c.title}{c.linked ? ' · linked' : ''}</option>
              ))}
            </select>
          </label>
          <Button size="sm" variant="outline" disabled={run.status === 'running' || paper?.status !== 'ready' || !other} onClick={() => void run.start()}>
            <Sparkles aria-hidden />
            Compare
          </Button>
        </div>
      )}
      {run.status === 'running' && (
        <div role="status" className="flex items-center justify-between gap-2 text-sm">
          <span>Comparing…</span>
          <Button size="sm" variant="outline" onClick={run.stop}>Stop</Button>
        </div>
      )}
      {run.status === 'confirm' && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>Passages from both papers go to {run.host}. Compare them?</span>
          <div className="flex gap-1">
            <Button size="sm" onClick={() => void run.confirm()}>Send and compare</Button>
            <Button size="sm" variant="ghost" onClick={run.stop}>Cancel</Button>
          </div>
        </div>
      )}
      {run.status === 'error' && run.problem && <p role="alert" className="text-sm text-destructive">{run.problem}</p>}
      {current && (
        <>
          <p className="text-sm text-muted-foreground">AI, compared with {otherTitle}</p>
          {offered.length === 0 && <p className="text-sm text-muted-foreground">{NOTHING_LEFT}</p>}
          <ul className="flex flex-col gap-3">
            {shown.map((line) => (
              <LinkRow
                key={line.index}
                line={line}
                otherTitle={otherTitle}
                busy={keep.isPending || drop.isPending}
                onKeep={() => onKeep(line.index)}
                onDrop={() => onDrop(line.index)}
              />
            ))}
          </ul>
          {failed && <p role="alert" className="text-sm text-destructive">{failed}</p>}
        </>
      )}
      {!!typed.data?.length && <KeptLinks links={typed.data} />}
    </section>
  )
}

/** One quote, under the paper it is from. */
function Quote({ from, text }: { from: string; text: string | null }) {
  if (!text) return null
  return (
    <div className="flex flex-col">
      <span className="text-xs text-muted-foreground">{from}:</span>
      <blockquote className="border-l-2 pl-2 text-muted-foreground">{text}</blockquote>
    </div>
  )
}

type RowProps = {
  line: LinkDraftLine
  otherTitle: string
  busy: boolean
  onKeep: () => void
  onDrop: () => void
}

/** One suggested link: its kind and text, a quote from each paper, then Keep / Drop (or "Kept as a link"). */
function LinkRow({ line, otherTitle, busy, onKeep, onDrop }: RowProps) {
  return (
    <li className="flex flex-col gap-1 text-sm">
      <div className="flex items-baseline gap-2">
        <span className="font-medium">{KIND_WORD[line.kind]}</span>
        <span>{line.text}</span>
      </div>
      <Quote from="This paper" text={line.a_quote} />
      <Quote from={otherTitle} text={line.b_quote} />
      {line.state === 'kept' ? (
        <p className="text-muted-foreground">Kept as a link</p>
      ) : (
        <div className="flex gap-1">
          <Button size="sm" variant="outline" disabled={busy} aria-label={`Keep: ${line.text}`} onClick={onKeep}>Keep</Button>
          <Button size="sm" variant="outline" disabled={busy} aria-label={`Drop: ${line.text}`} onClick={onDrop}>Drop</Button>
        </div>
      )}
    </li>
  )
}

/** The paper's typed links: kind, the other paper, and both quotes. */
function KeptLinks({ links }: { links: TypedLink[] }) {
  return (
    <div className="flex flex-col gap-2 pt-2">
      <h4 className="text-sm font-medium">Kept links</h4>
      <ul aria-label="Kept links" className="flex flex-col gap-3">
        {links.map((link) => (
          <li key={link.link_id} className="flex flex-col gap-1 text-sm">
            <div className="flex items-baseline gap-2">
              <span className="font-medium">{KIND_WORD[link.kind]}</span>
              <span>{link.other_title}</span>
            </div>
            <Quote from="This paper" text={link.this_quote} />
            <Quote from={link.other_title} text={link.other_quote} />
          </li>
        ))}
      </ul>
    </div>
  )
}
