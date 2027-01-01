import { useRef, type ChangeEvent } from 'react'
import { usePhotoChange } from '@/services/queries'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { profileErrorMessage } from './profileErrors'

/** Add, change or remove the photo. The photo is checked and re-encoded by the server. */
export function PhotoControls({ hasPhoto }: { hasPhoto: boolean }) {
  const change = usePhotoChange()
  const input = useRef<HTMLInputElement>(null)

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // so choosing the same picture again still fires a change
    if (file) change.mutate(file)
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} type="file" accept="image/jpeg,image/png" className="hidden" aria-label="Photo file" onChange={pick} />
        <Button variant="outline" size="sm" disabled={change.isPending} onClick={() => input.current?.click()}>
          {hasPhoto ? 'Change' : 'Add a photo'}
        </Button>
        {hasPhoto && (
          <Button variant="ghost" size="sm" disabled={change.isPending} onClick={() => change.mutate(null)}>
            Remove
          </Button>
        )}
      </div>
      {change.error && (
        <Alert variant="destructive" className="border-glass-border">
          <AlertDescription>{profileErrorMessage(change.error, 'Could not change the photo.')}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}
