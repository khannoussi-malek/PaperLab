import { useState, type FormEvent } from 'react'
import { sileo } from 'sileo'
import type { Profile } from '@/entities'
import { useUpdateProfile } from '@/services/queries'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { profileErrorMessage } from './profileErrors'

// The API's length limits, as the fields' maxLength. The ORCID iD has none beyond its own format.
const FIELDS = [
  { key: 'name', label: 'Name', max: 120 },
  { key: 'affiliation', label: 'Affiliation', max: 160 },
  { key: 'field', label: 'Research field', max: 120 },
  { key: 'orcid', label: 'ORCID iD', max: undefined },
] as const

type Key = (typeof FIELDS)[number]['key']
type Values = Record<Key, string>

const valuesOf = (profile: Profile): Values => ({
  name: profile.name ?? '',
  affiliation: profile.affiliation ?? '',
  field: profile.field ?? '',
  orcid: profile.orcid ?? '',
})

/** Blank means "no value": an empty field is sent as null, which clears it. */
const patchOf = (values: Values) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim() || null])) as Record<Key, string | null>

/** The name, affiliation, field and ORCID iD. One Save button, as the other settings forms have. */
export function ProfileForm({ profile }: { profile: Profile }) {
  const update = useUpdateProfile()
  const [values, setValues] = useState<Values>(() => valuesOf(profile))
  // When the saved details change (a save tidied them, or an ID was restored) the fields follow. Otherwise Save would
  // put the old details over the restored ones. A new style or photo changes none of these, so typing is kept.
  const saved = JSON.stringify(valuesOf(profile))
  const [shown, setShown] = useState(saved)
  if (saved !== shown) {
    setShown(saved)
    setValues(valuesOf(profile))
  }

  function save(event: FormEvent) {
    event.preventDefault()
    // A failure shows from update.error; the typed values stay in the fields.
    update.mutate(patchOf(values), { onSuccess: () => void sileo.success({ title: 'Profile saved' }) })
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={save}>
      <p className="text-sm text-muted-foreground">Nothing here is needed to use PaperLab, and nothing is sent anywhere.</p>
      {FIELDS.map(({ key, label, max }) => (
        <div key={key} className="flex flex-col gap-1.5">
          <Label htmlFor={`profile-${key}`}>{label}</Label>
          <Input
            id={`profile-${key}`}
            maxLength={max}
            value={values[key]}
            className="max-w-md"
            onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
          />
        </div>
      ))}
      {update.error && (
        <Alert variant="destructive" className="border-glass-border">
          <AlertDescription>{profileErrorMessage(update.error, 'Could not save your profile.')}</AlertDescription>
        </Alert>
      )}
      <div>
        <Button type="submit" variant="outline" disabled={update.isPending}>
          Save
        </Button>
      </div>
    </form>
  )
}
