import { SOURCE_NAMES } from '@/entities/candidateMeta'
import type { SearchRun } from '@/entities'
import { plural } from '@/entities/chartMeta'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { settingsHref } from '@/router/route'

/** The server ends a missing-key notice with where to fix it; a link does that job here. */
const SETTINGS_PATH = /: Settings → Paper sources\.$/
const SOURCES_SETTINGS = `${settingsHref}/sources`

const STATE_WORDS: Record<string, string> = {
  complete: 'finished',
  paused: 'paused',
  cooling_down: 'still failing',
  gave_up: 'gave up',
  disabled: 'off',
  fetching: 'searching',
}

/** States where a source didn't get its results. */
const STUCK = new Set(['cooling_down', 'gave_up'])

const sourceName = (id: string) => (Object.hasOwn(SOURCE_NAMES, id) ? SOURCE_NAMES[id as keyof typeof SOURCE_NAMES] : id)

/** What each source did on a run: a run's status only says the job ended, not that the search reached its sources. */
export function SourceResults({ run }: { run: SearchRun }) {
  const results = run.source_results ?? []
  const warnings = run.warnings ?? []
  if (results.length === 0 && warnings.length === 0) return null
  const stuck = results.filter((r) => STUCK.has(r.state))
  return (
    <section aria-label="What each source did" className="grid gap-1 border-b px-3 py-1.5 text-sm text-muted-foreground">
      {warnings.map((warning) => (
        <Alert key={warning.source} role="status" className="py-1.5">
          <AlertDescription className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1">{warning.message.replace(SETTINGS_PATH, '.')}</span>
            {warning.message.includes('Settings') && (
              <Button asChild size="sm" variant="outline">
                <a href={SOURCES_SETTINGS}>Open Paper sources</a>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      ))}
      {run.outcome === 'partial' && (
        <p className="font-medium text-foreground">Partial search: not every source finished, so results may be missing.</p>
      )}
      {results.length > 0 && (
        // Open by itself when a source didn't finish, and the line names it, so a failure is never folded away.
        <details open={stuck.length > 0}>
          <summary className="cursor-pointer">
            {[`Each source · ${plural(results.length, 'source')}${run.outcome === 'complete' ? ', all finished' : ''}`, ...stuck.map((r) => `${sourceName(r.source)} ${STATE_WORDS[r.state] ?? r.state}`)].join(' · ')}
          </summary>
          <ul className="grid gap-0.5">
            {results.map((result) => (
              <li key={result.source}>
                <span className="text-foreground">{sourceName(result.source)}</span>: {STATE_WORDS[result.state] ?? result.state} ·{' '}
                {plural(result.raw_count ?? 0, 'result')}, {result.new_hits ?? 0} new
                {result.reason ? ` · ${result.reason}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
