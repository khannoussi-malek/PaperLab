import { Mic } from 'lucide-react'
import { useVoiceStatus } from '@/services/queries'
import { Button } from '@/components/ui/button'
import type { useDictation } from './useDictation'
import { notReadyTooltip } from '@/lib/voiceStatus'

/** Dictate into a note: the words land in its text, for the reader to fix and save. Off while voice isn't ready;
 * an open microphone can always be turned off. */
export function DictateButton({ dictation }: { dictation: ReturnType<typeof useDictation> }) {
  const statusQuery = useVoiceStatus()
  const tooltip = notReadyTooltip(statusQuery.data, statusQuery.isError)
  return (
    <>
      {dictation.on && (
        <span role="status" className="mr-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-destructive" />
          {dictation.state === 'starting' ? 'Starting' : 'Listening'}
        </span>
      )}
      <Button
        type="button"
        variant={dictation.on ? 'secondary' : 'ghost'}
        size="sm"
        aria-pressed={dictation.on}
        title={dictation.on ? undefined : tooltip}
        disabled={!dictation.on && tooltip !== undefined}
        onClick={() => (dictation.on ? dictation.stop() : void dictation.start())}
      >
        <Mic aria-hidden />
        {dictation.on ? 'Stop dictating' : 'Dictate'}
      </Button>
    </>
  )
}

export function DictationProblem({ problem }: { problem: string | null }) {
  return problem ? <p role="alert" className="text-xs text-destructive">{problem}</p> : null
}
