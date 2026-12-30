import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { plural } from '@/entities/chartMeta'
import { readerHref } from '@/router/route'
import { useKnownPapers } from '@/services/queries'

/** With fewer papers a share says nothing about the search. */
const ENOUGH = 5

/** How many of the papers the owner added themselves the results include: the check a systematic review makes on its
 * query, with the missed papers behind a button. Nothing while there are too few to judge by. */
export function KnownPapersCheck({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false)
  const { data, isError } = useKnownPapers(workspaceId)
  if (isError) return <p role="alert">Couldn't check the results against your own papers.</p>
  if (!data || data.total < ENOUGH) return null
  const { total, found, missed } = data
  if (missed.length === 0) return <p>This workspace's results include all {total} papers you added yourself.</p>
  return (
    <div className="grid justify-items-start gap-1">
      <p>
        This workspace's results include {found.toLocaleString('en')} of the {total.toLocaleString('en')} papers you added yourself.{' '}
        <Button type="button" variant="link" size="xs" className="px-0" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'} the {plural(missed.length, 'missing paper')}
        </Button>
      </p>
      {open && (
        <>
          <p>If they belong to this topic, search again with words from their titles.</p>
          <ul className="max-h-48 w-full list-disc overflow-y-auto pl-5">
            {missed.map((paper) => <li key={paper.id}><a className="hover:underline" href={readerHref(paper.id)}>{paper.title}</a></li>)}
          </ul>
        </>
      )}
    </div>
  )
}
