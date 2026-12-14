import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { settingsSectionHref } from '@/router/route'
import { criteriaSet, unratedText } from '@/features/search/searchSetupText'
import type { Suggestions } from '@/features/search/useSuggestions'

const MODELS_SETTINGS = settingsSectionHref('models')
/** The server's messages that a working chat model would fix; any other message keeps its own advice. */
const MODEL_TROUBLE = /isn't available on|^Key rejected by|^Can't reach|^Set up a chat model/

/** Suggest with AI, in the results toolbar. Until there is a model and criteria it leads to the missing one, so it
 * is never a dead button. */
export function SuggestButton({ suggest, onAddCriteria }: { suggest: Suggestions; onAddCriteria: () => void }) {
  const { data, running, starting } = suggest
  if (!data || running) return null
  if (data.model_label === null) {
    return (
      <Button asChild size="sm" variant="outline">
        <a href={MODELS_SETTINGS} title="Set up a chat model in Settings to get suggestions"><Sparkles aria-hidden />Set up AI suggestions</a>
      </Button>
    )
  }
  const ready = criteriaSet(data)
  return (
    // Outline, not primary: Start is the step's one primary action. Sparkles marks it as AI.
    <Button
      type="button"
      size="sm"
      variant="outline"
      title={ready ? 'Suggest include or exclude for every unscreened result. You still decide.' : 'Add a research question or inclusion criteria first'}
      disabled={starting}
      onClick={ready ? suggest.start : onAddCriteria}
    >
      <Sparkles aria-hidden />
      {ready ? 'Suggest with AI' : 'Set up AI suggestions'}
    </Button>
  )
}

/** One line under the toolbar, only while suggestions run or after they failed. */
export function SuggestStatus({ suggest }: { suggest: Suggestions }) {
  const { data, running, error, unrated } = suggest
  if (!data) return null
  if (running) {
    const percent = data.suggest_total > 0 ? Math.round((data.suggest_done / data.suggest_total) * 100) : null
    return (
      <div className="flex items-center gap-3 border-b px-3 py-1.5 text-xs text-muted-foreground">
        <p className="shrink-0 tabular-nums">Suggesting… {data.suggest_done} / {data.suggest_total}</p>
        <Progress aria-label="Suggesting" value={percent} className="min-w-0 flex-1" />
        <Button type="button" size="xs" variant="outline" disabled={data.suggest_status === 'stopping'} onClick={suggest.stop}>Stop</Button>
      </div>
    )
  }
  if (!error) return null
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 text-sm">
      <p className="min-w-0 text-destructive">{error}</p>
      {unrated > 0 && <p className="text-xs text-muted-foreground">{unratedText(unrated)}</p>}
      {MODEL_TROUBLE.test(error) && (
        <Button asChild size="xs" variant="outline"><a href={MODELS_SETTINGS}>Choose a model</a></Button>
      )}
    </div>
  )
}
