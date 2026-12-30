import { useState } from 'react'
import { usePaperSources } from '@/services/queries'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { errorText } from '@/features/search/schedule'
import type { SearchRunCreate, SearchRunSource } from '@/entities'
import { READ_ONLY_TEXT } from '@/lib/errorWords'
import { useReadOnlyWorkspace } from '@/features/workspaces/readOnlyContext'

// Search/discovery sources only (spec §6) — mirrors the backend's SearchSource Literal. Unpaywall is DOI-only PDF
// enrichment, never fanned out to by search_batch, so it's excluded here regardless of its own settings switch
// (C1: sending it used to 422 every Start click). A Record, not an array: adding a search source to the backend's
// SearchRunSource union without adding it here is now a compiler error, not a silent no-op. IACR ePrint DOES belong
// here: its backend SourceSpec (source_registry.py) has no one-shot `ask` at all, so it never participates in any
// one-shot lookup path (including FindPapersButton.tsx, which has no source list of its own to exclude it from --
// it just calls useSearchPapers with no per-source enumeration). It DOES have a `page` function, and search_page
// is only ever reached through a Workspace Search run, so this Start-button source list is the one place IACR's
// harvested rows can actually surface (M32 batch6a final review,
// fix 1 -- the prior exclusion here, following Task 8's own brief, made the whole feature unreachable from the UI).
// bioRxiv and medRxiv share this same reasoning: neither has a one-shot `ask` either, both only ever surface
// through their own harvested local index via `page()`, so they belong here too.
const SEARCH_SOURCES: Record<SearchRunSource, true> = {
  arxiv: true, crossref: true, core: true, semantic_scholar: true, openalex: true, pubmed: true,
  pmc: true, europe_pmc: true, zenodo: true, hal: true, acm_dl: true, ssrn: true, doaj: true, openaire: true,
  iacr_eprint: true, biorxiv: true, medrxiv: true, dblp: true, openreview: true, acl_anthology: true,
}

export function isSearchSource(id: string): id is SearchRunSource {
  return id in SEARCH_SOURCES
}

const FROM_PAPERS_TITLE =
  "Finds papers cited by or citing the ones in this workspace and the results you marked relevant. To start from someone else's reading list, paste its DOIs or .bib in the search box."
const FROM_PASTED_TITLE = 'Finds papers cited by or citing the ones you pasted, and lists those too. Nothing is added to your library.'
const OPENALEX_OFF_TITLE = 'Needs OpenAlex: turn it on in Settings → Paper sources.'

/** How many papers the box names by DOI when it holds a pasted list or .bib; 0 for a search, which may name one. */
export function pastedDois(text: string): number {
  const dois = text.replaceAll(',10.', ' 10.').match(/10\.\d{4,9}\/[^\s{}"<>|]+/g) ?? []
  const count = new Set(dois.map((doi) => doi.toLowerCase().replace(/[.,;)\]]+$/, ''))).size
  return count >= 2 ? count : 0
}

export function SearchControls({
  onStart,
  onFromPapers,
  onStop,
  isRunning,
  onQueryChange,
  error,
}: {
  onStart: (args: SearchRunCreate) => void
  /** M92: start a citation search from the workspace's own papers, or from the DOIs or .bib pasted in the box. */
  onFromPapers?: (references?: string) => void
  onStop?: () => void
  isRunning: boolean
  /** Lets a sibling (Saved searches) prefill from what is typed here. */
  onQueryChange?: (query: string) => void
  /** The server's code from a refused Start; shown as a plain sentence. */
  error?: string
}) {
  const [query, setQuery] = useState('')
  const readOnly = useReadOnlyWorkspace()
  const [yearFrom, setYearFrom] = useState('')
  const [yearTo, setYearTo] = useState('')
  const paperSources = usePaperSources()
  // undefined until usePaperSources resolves, so Start stays disabled rather than sending an empty/wrong list.
  const enabledSources = paperSources.data?.sources
    .filter((source) => source.enabled && isSearchSource(source.id))
    .map((source) => source.id as SearchRunSource)

  // Only the filled years go in, so an empty box never becomes year_from: 0.
  const filters: SearchRunCreate['filters'] = {
    ...(yearFrom ? { year_from: Number(yearFrom) } : {}),
    ...(yearTo ? { year_to: Number(yearTo) } : {}),
  }

  const yearsReversed = Boolean(yearFrom && yearTo && Number(yearFrom) > Number(yearTo))
  const openalexOn = paperSources.data?.sources.some((source) => source.id === 'openalex' && source.enabled) ?? false
  const message = errorText(error)
  const pasted = pastedDois(query)

  return (
    <div className="border-b">
    <div className="flex flex-wrap items-center gap-2 p-3 lg:flex-nowrap">
      <label htmlFor="search-query" className="sr-only">
        Search query
      </label>
      <Input
        id="search-query"
        aria-label="Search query"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          onQueryChange?.(e.target.value)
        }}
        placeholder="e.g. large language model AND code review"
        disabled={isRunning}
      />
      {([['From year', 'From', yearFrom, setYearFrom], ['To year', 'To', yearTo, setYearTo]] as const).map(([label, short, value, set]) => (
        <Input
          key={label}
          type="number"
          min={1900}
          max={2100}
          aria-label={label}
          placeholder={short}
          className="w-28 tabular-nums"
          value={value}
          onChange={(e) => set(e.target.value)}
          disabled={isRunning}
        />
      ))}
      {isRunning ? (
        <Button variant="destructive" onClick={onStop}>
          Stop
        </Button>
      ) : (
        <Button
          onClick={() => onStart({ query, filters, sources: enabledSources!, query_overrides: {} })}
          disabled={readOnly || !query || pasted > 0 || !enabledSources || enabledSources.length === 0 || yearsReversed}
          title={readOnly ? READ_ONLY_TEXT : pasted ? 'These are DOIs, not search words: use the button beside it.' : undefined}
        >
          Start
        </Button>
      )}
      {onFromPapers && !isRunning && (
        <Button
          variant="outline"
          onClick={() => onFromPapers(pasted ? query : undefined)}
          // OpenAlex off: still clickable, so the server's "turn it on" answer shows (a disabled button's title doesn't)
          disabled={readOnly}
          title={readOnly ? READ_ONLY_TEXT : !openalexOn ? OPENALEX_OFF_TITLE : pasted ? FROM_PASTED_TITLE : FROM_PAPERS_TITLE}
          className="shrink-0"
        >
          {pasted ? `From these ${pasted} papers` : 'From my papers'}
        </Button>
      )}
    </div>
    {message && (
      <Alert variant="destructive" className="mx-3 mb-3 w-auto">
        <AlertDescription>{message}</AlertDescription>
      </Alert>
    )}
    </div>
  )
}
