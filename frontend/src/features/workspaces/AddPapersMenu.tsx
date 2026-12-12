import { ChevronDown, FileUp, Library, Plus, Search, Upload } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { glass } from '@/components/glass'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FindPapersButton } from '@/features/discovery/FindPapersButton'
import { READ_ONLY_TEXT } from '@/lib/errorWords'
import { cn } from '@/lib/utils'
import { ImportFromZoteroButton } from '@/features/library/ImportFromZoteroButton'

type Props = {
  onUpload: (files: File[]) => void
  isPending: boolean
  /** Inside a workspace: what's added lands there too. */
  workspaceId?: string
  /** Inside a workspace: "Add from library" opens its picker. */
  onAddFromLibrary?: () => void
  /** A read-only workspace can't take papers from the library. */
  readOnly?: boolean
}

function Item({ icon, label, line, onSelect, disabled }: { icon: ReactNode; label: string; line: string; onSelect: () => void; disabled?: boolean }) {
  return (
    <DropdownMenuItem disabled={disabled} onSelect={onSelect} className="items-start">
      {icon}
      <span className="flex flex-col">
        <span data-item-label>{label}</span>
        <span className="text-xs text-muted-foreground">{line}</span>
      </span>
    </DropdownMenuItem>
  )
}

/** One "Add papers" button for every way in. The dialogs and the file input sit outside the menu, so they outlive it. */
export function AddPapersMenu({ onUpload, isPending, workspaceId, onAddFromLibrary, readOnly }: Props) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [dialog, setDialog] = useState<'find' | 'zotero' | null>(null)
  const show = (which: 'find' | 'zotero') => (open: boolean) => setDialog(open ? which : null)

  return (
    <>
      {/* Non-modal, so closing it to open a dialog leaves the page clickable. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button aria-label="Add papers">
            <Plus aria-hidden />
            {isPending ? 'Uploading…' : 'Add papers'}
            <ChevronDown aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className={cn(glass, 'w-64 bg-glass-strong ring-glass-border')}>
          {onAddFromLibrary && (
            <Item icon={<Library aria-hidden />} label="Add from library" line={readOnly ? READ_ONLY_TEXT : 'Papers you already have'} disabled={readOnly} onSelect={onAddFromLibrary} />
          )}
          <Item icon={<Upload aria-hidden />} label="Upload PDFs" line="From your computer" disabled={isPending} onSelect={() => fileInput.current?.click()} />
          <Item icon={<Search aria-hidden />} label="Find by DOI or title" line="Look a paper up online" onSelect={() => setDialog('find')} />
          <Item icon={<FileUp aria-hidden />} label="Import from Zotero" line=".bib, .ris, CSL-JSON, or the zip with PDFs" onSelect={() => setDialog('zotero')} />
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={fileInput}
        type="file"
        accept="application/pdf"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])]
          e.currentTarget.value = ''
          if (files.length > 0) onUpload(files)
        }}
      />
      <FindPapersButton workspaceId={workspaceId} open={dialog === 'find'} onOpenChange={show('find')} />
      <ImportFromZoteroButton workspaceId={workspaceId} open={dialog === 'zotero'} onOpenChange={show('zotero')} />
    </>
  )
}
