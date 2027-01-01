import { useState, type FormEvent } from 'react'
import { sileo } from 'sileo'
import { useRestoreProfile } from '@/services/queries'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { profileErrorMessage } from './profileErrors'

/** Asks before an ID is replaced. The passphrase lives only in this dialog's state, and is cleared after each try. */
export function RestoreDialog({ onClose }: { onClose: () => void }) {
  const restore = useRestoreProfile()
  const [file, setFile] = useState<File | null>(null)
  const [passphrase, setPassphrase] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      await restore(file, passphrase)
      sileo.success({ title: 'Your ID is restored' })
      onClose()
    } catch (caught) {
      setError(profileErrorMessage(caught, 'Could not restore the ID.'))
    } finally {
      setPassphrase('')
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Restore an ID</DialogTitle>
          <DialogDescription>This replaces the ID on this computer. Your papers, notes and history stay.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="restore-file">ID file</Label>
            <Input id="restore-file" type="file" accept=".paperlab-id" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="restore-passphrase">Backup passphrase</Label>
            <Input
              id="restore-passphrase"
              type="password"
              autoComplete="off"
              value={passphrase}
              onChange={(event) => setPassphrase(event.target.value)}
            />
          </div>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button variant="outline" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !file || passphrase === ''}>
              {busy ? 'Restoring…' : 'Restore this ID'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
