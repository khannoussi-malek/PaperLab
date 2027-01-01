import { useState } from 'react'
import { sileo } from 'sileo'
import { copyText } from '@/lib/clipboard'
import { useProfile, useProfilePhoto, useProfileQr } from '@/services/queries'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { IdCard, cardMarkup } from './card/IdCard'
import { exportCard } from './card/exportCard'
import { canvasMeasure } from './card/measure'
import { IdBackup } from './IdBackup'
import { PhotoControls } from './PhotoControls'
import { ProfileForm } from './ProfileForm'
import { StylePicker } from './StylePicker'
import { profileErrorMessage, saveFile } from './profileErrors'

const CARD_FILE = 'paperlab-card.png'

/** The "Profile" section: the ID card, its style, photo, the form, and the ID backup. Nothing here is required. */
export function ProfileSettings() {
  const profile = useProfile()
  const photo = useProfilePhoto(profile.data)
  const qr = useProfileQr(profile.data?.person_id)
  const [error, setError] = useState<string | null>(null)
  const saved = profile.data
  const photoUri = (saved?.has_photo && photo.data) || null
  const qrText = qr.data ?? null

  async function copyId() {
    if (!saved) return
    setError(null)
    try {
      // The full ID, not the short code: that is what a workspace needs to add this person.
      await copyText(saved.person_id)
      sileo.success({ title: 'ID copied' })
    } catch (caught) {
      setError(profileErrorMessage(caught, 'Could not copy the ID.'))
    }
  }

  async function downloadCard() {
    if (!saved) return
    setError(null)
    try {
      saveFile(await exportCard(cardMarkup(saved, photoUri, qrText, saved.card_style, canvasMeasure)), CARD_FILE)
    } catch (caught) {
      setError(profileErrorMessage(caught, 'Could not download the card.'))
    }
  }

  return (
    <section aria-labelledby="profile-heading" className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <h2 id="profile-heading" className="font-heading text-xl font-semibold">
          Profile
        </h2>
        <p className="text-sm text-muted-foreground">Your name and ID card. Fill in what you like; the rest can stay empty.</p>
      </div>

      {profile.isError && (
        <Alert variant="destructive" className="border-glass-border">
          <AlertDescription>{profileErrorMessage(profile.error, 'Could not load your profile.')}</AlertDescription>
        </Alert>
      )}
      {saved && (
        <>
          <div className="flex max-w-xl flex-col gap-3">
            <IdCard profile={saved} photo={photoUri} qrSvg={qrText} style={saved.card_style} />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={copyId}>
                Copy ID
              </Button>
              <Button variant="outline" size="sm" onClick={downloadCard}>
                Download card
              </Button>
            </div>
            <p className="text-sm">
              <span className="font-mono tabular-nums">{saved.short_id}</span>
            </p>
            <p className="text-sm text-muted-foreground">
              Compare this short code by phone or in person. To be added to a workspace, send the full ID.
            </p>
            {error && (
              <Alert variant="destructive" className="border-glass-border">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">Card style</h3>
            <StylePicker profile={saved} photo={photoUri} qrSvg={qrText} />
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">Photo</h3>
            <PhotoControls hasPhoto={saved.has_photo} />
          </div>

          <ProfileForm profile={saved} />
          <IdBackup />
        </>
      )}
    </section>
  )
}
