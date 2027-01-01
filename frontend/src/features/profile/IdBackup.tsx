import { useState, type FormEvent } from 'react'
import { sileo } from 'sileo'
import { useDownloadBackup } from '@/services/queries'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RestoreDialog } from './RestoreDialog'
import { profileErrorMessage, saveFile } from './profileErrors'

const MIN_PASSPHRASE = 12

/** Back up the ID to a file locked with a passphrase, or restore one. PaperLab keeps no copy of the passphrase. */
export function IdBackup() {
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [restoring, setRestoring] = useState(false)
  const downloadBackup = useDownloadBackup()
  const ready = first.length >= MIN_PASSPHRASE && first === second

  async function backUp(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const { blob, name } = await downloadBackup(first)
      saveFile(blob, name)
      sileo.success({ title: 'Backup saved' })
    } catch (caught) {
      setError(profileErrorMessage(caught, 'Could not back up the ID.'))
    } finally {
      // The passphrase is never left in the fields, whether the backup worked or not.
      setFirst('')
      setSecond('')
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="backup-heading" className="flex flex-col gap-4">
      <h3 id="backup-heading" className="font-heading text-lg font-semibold">
        Back up your ID
      </h3>
      <p className="text-sm text-muted-foreground">
        If you lose this computer without a backup, you can't get this ID back.
      </p>
      <form className="flex flex-col gap-4" onSubmit={backUp}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="backup-passphrase">Passphrase</Label>
          <Input
            id="backup-passphrase"
            type="password"
            autoComplete="new-password"
            value={first}
            className="max-w-md"
            onChange={(event) => setFirst(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="backup-passphrase-again">Passphrase again</Label>
          <Input
            id="backup-passphrase-again"
            type="password"
            autoComplete="new-password"
            value={second}
            className="max-w-md"
            onChange={(event) => setSecond(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">At least 12 characters. PaperLab can't recover it.</p>
        </div>
        {error && (
          <Alert variant="destructive" className="border-glass-border">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" disabled={!ready || busy}>
            {busy ? 'Locking…' : 'Download backup'}
          </Button>
          <Button type="button" variant="outline" onClick={() => setRestoring(true)}>
            Restore an ID…
          </Button>
        </div>
      </form>
      {restoring && <RestoreDialog onClose={() => setRestoring(false)} />}
    </section>
  )
}
