import { Button } from '@/components/ui/button'
import { useNotes } from '@/services/queries/notes'
import { useTypedLinks } from '@/services/queries/linksDraft'
import { hasHandout } from './handout'

/** "Handout": downloads the paper's one-page markdown handout, built from what the reader wrote or kept. */
export function HandoutButton({ paperId }: { paperId: string }) {
  const notes = useNotes(paperId).data ?? []
  const typed = useTypedLinks(paperId).data ?? []
  if (!hasHandout(notes, typed.length)) {
    return <Button size="sm" variant="outline" className="self-start" disabled title="Keep a nugget, a link or an open problem first">Handout</Button>
  }
  return (
    <Button size="sm" variant="outline" className="self-start" asChild>
      <a href={`/api/papers/${paperId}/handout.md`} download>Handout</a>
    </Button>
  )
}
