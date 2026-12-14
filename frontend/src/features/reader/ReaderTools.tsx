import { ChevronDown, Frame, PencilLine, Table2, Wrench } from 'lucide-react'
import type { ReactNode } from 'react'
import { glass } from '@/components/glass'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

/** Puts the keyboard on Tools once something it opened, or switched on, is gone from the page. */
export const focusReaderTools = () =>
  window.setTimeout(() => document.querySelector<HTMLElement>('[data-reader-tools]')?.focus())

type Props = {
  /** Set with a PDF: what needs pages to work on. */
  onCapture?: () => void
  onDrawFigure?: () => void
  onEditDetails: () => void
  /** The reading lenses (M16) and the paper's tags, as menu items; the page supplies them. */
  lensItems?: ReactNode
  tagItems?: ReactNode
}

/** What the reader needs now and then, in one menu. Whatever is switched on here shows in the toolbar until it is off. */
export function ReaderTools({ onCapture, onDrawFigure, onEditDetails, lensItems, tagItems }: Props) {
  return (
    // modal={false}: a tool picked here is used on the page at once, and a modal menu blocks the page while it closes.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" data-reader-tools className="shrink-0">
          <Wrench aria-hidden />
          <span className="max-md:sr-only">Tools</span>
          <ChevronDown aria-hidden className="max-md:hidden" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={cn(glass, 'w-52 bg-glass-strong ring-glass-border')}>
        {lensItems}
        {onCapture && (
          <DropdownMenuItem onSelect={onCapture}>
            <Table2 aria-hidden />
            Capture table
          </DropdownMenuItem>
        )}
        {onDrawFigure && (
          <DropdownMenuItem onSelect={onDrawFigure}>
            <Frame aria-hidden />
            Note on figure
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={onEditDetails}>
          <PencilLine aria-hidden />
          Edit details…
        </DropdownMenuItem>
        {tagItems}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
