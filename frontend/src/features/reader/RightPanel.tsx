import { ChevronDown } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { glass } from '@/components/glass'
import { fadeIn } from '@/components/motion'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { ReaderTab } from '@/router/route'
import { cn } from '@/lib/utils'
import { PanelResizeHandle } from '@/components/PanelResizeHandle'
import { READER_PANEL } from './panelWidth'

type Props = {
  tab: ReaderTab
  onTabChange: (tab: ReaderTab) => void
  /** The pass Read opens on before any pass has been shown this visit. */
  readDefault: ReaderTab
  width: number
  onWidthChange: (width: number) => void
  notes: ReactNode
  chat: ReactNode
  /** The three passes; picks its own pass from `tab`. */
  read: ReactNode
  /** References and Similar; picks its own view from `tab`. */
  related: ReactNode
  data: ReactNode
  evidence: ReactNode
}

type Group = 'notes' | 'chat' | 'read' | 'related' | 'data' | 'evidence'
const READ: readonly ReaderTab[] = ['pass1', 'quiz', 'pass3']
const RELATED: readonly ReaderTab[] = ['references', 'similar']
const MORE = [
  { tab: 'data', label: 'Data' },
  { tab: 'evidence', label: 'Evidence' },
] as const

/** Which of the five top choices a tab sits under. */
const groupOf = (tab: ReaderTab): Group => (READ.includes(tab) ? 'read' : RELATED.includes(tab) ? 'related' : (tab as Group))

// Every panel stays mounted, so a streaming answer, a note draft, a running AI job and each panel's scroll position
// survive a switch. `text-base` undoes TabsContent's `text-sm`, which would shrink the note cards.
const panel = cn('flex min-h-0 flex-1 flex-col text-base data-[state=inactive]:hidden', fadeIn)

/** The reader's side panel: Notes, Chat, Read (the three passes), Related (references, similar) and More (Data, Evidence). */
export function RightPanel({ tab, onTabChange, readDefault, width, onWidthChange, notes, chat, read, related, data, evidence }: Props) {
  // The last pass and the last related view shown this visit: Read and Related reopen where the reader left them.
  const lastRead = useRef<ReaderTab | null>(null)
  const lastRelated = useRef<ReaderTab>('references')
  useEffect(() => {
    if (READ.includes(tab)) lastRead.current = tab
    if (RELATED.includes(tab)) lastRelated.current = tab
  }, [tab])
  const group = groupOf(tab)
  const more = MORE.find((item) => item.tab === tab)

  function pick(value: string) {
    if (value === 'read') onTabChange(lastRead.current ?? readDefault)
    else if (value === 'related') onTabChange(lastRelated.current)
    else onTabChange(value as ReaderTab)
  }

  return (
    <Tabs
      data-glass-area="reader"
      value={group}
      onValueChange={pick}
      className={cn('reader-panel relative min-h-0 gap-0 border-l border-glass-border max-md:flex-1 max-md:border-l-0', glass)}
    >
      {/* A phone's panel covers the whole window: nothing to resize. */}
      <div className="max-md:hidden">
        <PanelResizeHandle limits={READER_PANEL} width={width} onWidthChange={onWidthChange} />
      </div>
      {/* One pill holds the tabs and, beside them, the More menu: a tablist holds only tabs, so More sits outside it. */}
      <div id="reader-panel-tabs" className="mx-4 mt-3 flex h-8 w-fit items-center rounded-lg bg-muted p-[3px] text-muted-foreground">
        <TabsList className="h-full bg-transparent p-0">
          <TabsTrigger value="notes">Notes</TabsTrigger>
          <TabsTrigger value="chat">Chat</TabsTrigger>
          <TabsTrigger value="read">Read</TabsTrigger>
          <TabsTrigger value="related">Related</TabsTrigger>
        </TabsList>
        <DropdownMenu>
          <DropdownMenuTrigger
            data-active={more ? 'true' : undefined}
            className={cn(
              'inline-flex h-[calc(100%-1px)] items-center gap-1 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-foreground/60',
              'hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
              'data-active:bg-background data-active:text-foreground data-active:shadow-sm'
            )}
          >
            {more?.label ?? 'More'}
            <ChevronDown aria-hidden className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto">
            {MORE.map((item) => (
              <DropdownMenuItem key={item.tab} onClick={() => onTabChange(item.tab)}>
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <TabsContent value="notes" forceMount className={panel}>
        {notes}
      </TabsContent>
      <TabsContent value="chat" forceMount className={panel}>
        {chat}
      </TabsContent>
      <TabsContent value="read" forceMount className={panel}>
        {read}
      </TabsContent>
      <TabsContent value="related" forceMount className={panel}>
        {related}
      </TabsContent>
      <TabsContent value="data" forceMount className={panel}>
        {data}
      </TabsContent>
      <TabsContent value="evidence" forceMount className={panel}>
        {evidence}
      </TabsContent>
    </Tabs>
  )
}
