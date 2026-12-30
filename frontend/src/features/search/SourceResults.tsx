import { TriangleAlert } from 'lucide-react'
import { SOURCE_NAMES } from '@/entities/candidateMeta'
import type { ReactNode } from 'react'
import type { SearchRun } from '@/entities'
import { plural } from '@/entities/chartMeta'
import { Button } from '@/components/ui/button'
import { Term } from '@/components/Term'
import { pausedText } from '@/features/search/continueText'
import { totalRawFound } from '@/services/queries'
import { settingsSectionHref } from '@/router/route'

/** The server ends a missing-key notice with where to fix it; a link does that job here. */
const SETTINGS_PATH = /: Settings → Paper sources\.$/
const SOURCES_SETTINGS = settingsSectionHref('sources')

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

const stateWords = (state: string) => STATE_WORDS[state] ?? state
const day = (iso: string) => new Date(iso).toLocaleDateString('en', { dateStyle: 'medium' })
const inSettings = (warning: { message: string }) => warning.message.includes('Settings')
const warningText = (message: string) => message.replace(SETTINGS_PATH, '.')

/** "Stopped early after 29 min, 4 sources not finished"; null when the run used its time normally. */
function cutShortText(run: SearchRun): string | null {
  if (run.stats_json?.cut_short !== true || !run.stopped_at) return null
  const minutes = Math.round((Date.parse(run.stopped_at) - Date.parse(run.started_at)) / 60000)
  const unfinished = (run.stats_json.unfinished_sources as string[] | undefined) ?? []
  return `Stopped early after ${minutes} min, ${plural(unfinished.length, 'source')} not finished`
}

/** What went wrong on a run, one line each, or nothing. A run's status only says the job ended, so a source that
 * failed is always named here; the reasons are in the details. */
export function SourceTrouble({ run }: { run: SearchRun }) {
  const stuck = (run.source_results ?? []).filter((r) => STUCK.has(r.state))
  const stuckIds = new Set<string>(stuck.map((r) => r.source))
  const warnings = run.warnings ?? []
  const partial = run.outcome === 'partial'
  const what = [cutShortText(run), ...stuck.map((r) => `${sourceName(r.source)} ${stateWords(r.state)}`)].filter(Boolean).join(' · ')
  // A pass that only paused has nothing wrong with it: the run line says Paused and offers Continue.
  const line = what || (partial && !pausedText(run) ? 'Not every source finished' : '')
  return (
    <>
      {line && (
        <Trouble text={`${line}.${partial ? ' Results may be missing.' : ''}`} fix={warnings.some((w) => stuckIds.has(w.source) && inSettings(w))} />
      )}
      {warnings.filter((w) => !stuckIds.has(w.source)).map((w) => <Trouble key={w.source} text={warningText(w.message)} fix={inSettings(w)} />)}
    </>
  )
}

function Trouble({ text, fix }: { text: string; fix: boolean }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 text-sm">
      <TriangleAlert aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1 basis-48 sm:flex-none sm:basis-auto">{text}</p>
      {fix && <Button asChild size="xs" variant="outline"><a href={SOURCES_SETTINGS}>Open Paper sources</a></Button>}
    </div>
  )
}

/** Everything else about a run, behind its Details button: when, how much before duplicates, and each source. */
export function SourceDetails({ run, children }: { run: SearchRun; children?: ReactNode }) {
  const results = run.source_results ?? []
  const found = totalRawFound(run)
  return (
    <section aria-label="Search details" className="grid gap-1 border-b px-3 py-2 text-sm text-muted-foreground">
      <p>{[`Run on ${day(run.started_at)}`, pausedText(run)].filter(Boolean).join(' · ')}</p>
      {/* Bigger than the new results: one paper found by three sources counts three times. */}
      {found !== undefined && (
        <p>
          {found.toLocaleString('en')} found before duplicates merged into <Term term="results">results</Term>.{' '}
          <Term term="identified">How this differs from PRISMA</Term>
        </p>
      )}
      {(run.warnings ?? []).map((w) => <p key={w.source}>{warningText(w.message)}</p>)}
      {results.length > 0 && (
        <ul className="grid gap-0.5">
          {results.map((result) => (
            <li key={result.source}>
              <span className="text-foreground">{sourceName(result.source)}</span>: {stateWords(result.state)} ·{' '}
              {plural(result.raw_count ?? 0, 'result')}, {result.new_hits ?? 0} new
              {result.reason ? ` · ${result.reason}` : ''}
            </li>
          ))}
        </ul>
      )}
      {children}
    </section>
  )
}
