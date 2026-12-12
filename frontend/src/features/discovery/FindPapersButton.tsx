import { Info, Search } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useSearchPapers } from '@/services/queries'
import { glass } from '@/components/glass'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ErrorAlert } from '@/components/ErrorAlert'
import { Hint } from '@/components/Hint'
import { cn } from '@/lib/utils'
import { CandidateList } from './CandidateList'

const QUERY_LABEL = 'Title, DOI, arXiv ID or OpenAlex ID'

/** "Find papers" and its dialog: search outside the library, then add a paper that has a free PDF. Given `open`, it
 * renders only the dialog, opened from elsewhere (the Add papers menu). */
export function FindPapersButton({
  workspaceId,
  label = 'Find papers',
  hint,
  open,
  onOpenChange,
}: {
  workspaceId?: string
  label?: string
  hint?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState<string | null>(null)
  const results = useSearchPapers(query)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (draft.trim()) setQuery(draft.trim())
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open === undefined && (
        <Hint hint={hint}>
          <DialogTrigger asChild>
            <Button variant="outline">
              <Search aria-hidden />
              {label}
            </Button>
          </DialogTrigger>
        </Hint>
      )}
      <DialogContent className={cn(glass, 'bg-glass-strong ring-glass-border sm:max-w-2xl')}>
        <DialogHeader>
          <DialogTitle>Find papers</DialogTitle>
          <DialogDescription>
            Search by title or identifier. Add downloads a free PDF when there is one (arXiv, a repository or an
            open-access publisher). Without one, you can save the paper without a PDF.
          </DialogDescription>
        </DialogHeader>
        <form className="flex gap-2" onSubmit={submit}>
          <Input
            aria-label={QUERY_LABEL}
            placeholder={QUERY_LABEL}
            maxLength={500}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button type="submit" disabled={!draft.trim() || results.isFetching}>
            {results.isFetching ? 'Searching…' : 'Search'}
          </Button>
        </form>
        {query !== null && (
          <div className="flex max-h-[60vh] min-h-0 flex-col gap-3 overflow-y-auto">
            {results.isError && <ErrorAlert message={results.error.message} />}
            {/* Sources that failed while others answered: worth knowing, not an error. */}
            {results.data !== undefined && results.data.notices.length > 0 && (
              <Alert role="status" className={cn('search-notices border-glass-border', glass)}>
                <Info aria-hidden />
                <AlertDescription>{results.data.notices.join(' ')}</AlertDescription>
              </Alert>
            )}
            {results.data !== undefined ? (
              <CandidateList
                candidates={results.data.results}
                empty="No papers found. Try the exact title, a DOI or an arXiv ID."
                workspaceId={workspaceId}
              />
            ) : (
              !results.isError && <p className="text-muted-foreground">Searching…</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
