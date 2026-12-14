import { ListFilter } from 'lucide-react'
import type { LensId } from '@/entities'
import { glass } from '@/components/glass'
import { DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { LensReader } from './useLensReader'

/** The reading lenses in the reader's Tools menu. One that is on shows in the toolbar too (`LensPicker`). */
export function LensMenu({ reader }: { reader: LensReader }) {
  if (reader.lenses.length === 0) return null
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <ListFilter aria-hidden />
        Show sections
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className={cn(glass, 'bg-glass-strong ring-glass-border')}>
        <DropdownMenuRadioGroup value={reader.lensId} onValueChange={(value) => reader.pick(value as LensId)}>
          {reader.lenses.map((lens) => (
            <DropdownMenuRadioItem key={lens.id} value={lens.id}>
              {lens.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
