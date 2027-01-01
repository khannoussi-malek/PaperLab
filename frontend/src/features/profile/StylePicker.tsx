import type { Profile } from '@/entities'
import { useUpdateProfile } from '@/services/queries'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { IdCard } from './card/IdCard'
import type { CardStyle } from './card/cardSvg'
import { profileErrorMessage } from './profileErrors'

const STYLES: { value: CardStyle; label: string }[] = [
  { value: 'index_card', label: 'Index card' },
  { value: 'reading_pattern', label: 'Reading pattern' },
  { value: 'first_page', label: 'First page' },
  { value: 'blueprint', label: 'Blueprint' },
  { value: 'book_cover', label: 'Book cover' },
  { value: 'citation_graph', label: 'Citation graph' },
]

type Props = { profile: Profile; photo: string | null; qrSvg: string | null }

/** Three live previews of the person's own card. Choosing one saves it at once. */
export function StylePicker({ profile, photo, qrSvg }: Props) {
  const update = useUpdateProfile()
  return (
    <div className="flex flex-col gap-2">
      <RadioGroup
        aria-label="Card style"
        value={profile.card_style}
        onValueChange={(value) => update.mutate({ card_style: value as CardStyle })}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
      >
        {STYLES.map(({ value, label }) => {
          const id = `card-style-${value}`
          return (
            <div key={value} className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <RadioGroupItem id={id} value={value} disabled={update.isPending} />
                <Label htmlFor={id} className="text-sm">
                  {label}
                </Label>
              </div>
              <IdCard profile={profile} photo={photo} qrSvg={qrSvg} style={value} />
            </div>
          )
        })}
      </RadioGroup>
      {update.error && (
        <Alert variant="destructive" className="border-glass-border">
          <AlertDescription>{profileErrorMessage(update.error, 'Could not save the card style.')}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}
