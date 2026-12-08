import { useEffect, useRef, type ReactNode } from 'react'
import { glass } from '@/components/glass'
import { fadeIn } from '@/components/motion'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { ReaderTab } from '@/router/route'
import { cn } from '@/lib/utils'
import { PanelResizeHandle } from '@/components/PanelResizeHandle'
import { READER_PANEL } from './panelWidth'

type Props = {
  tab: ReaderTab
  onTabChange: (tab: ReaderTab) => void
  width: number
  onWidthChange: (width: number) => void
  notes: ReactNode
  chat: ReactNode
  data: ReactNode
  similar: ReactNode
  references: ReactNode
  evidence: ReactNode
  lens: ReactNode
  pass1: ReactNode
  quiz: ReactNode
  pass3: ReactNode
}

// Both panels stay mounted, so a streaming answer, a note draft and each panel's scroll position survive a
// tab switch. `text-base` undoes TabsContent's `text-sm`, which would shrink the note cards.
const panel = cn('flex min-h-0 flex-1 flex-col text-base data-[state=inactive]:hidden', fadeIn)

export function RightPanel({ tab, onTabChange, width, onWidthChange, notes, chat, data, similar, references, evidence, lens, pass1, quiz, pass3 }: Props) {
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Keep the active tab inside the scrolling list. Sets the list's own scrollLeft, so no ancestor (the page) scrolls.
    const list = listRef.current
    const active = list?.querySelector('[data-state="active"]')
    if (!list || !active) return
    const box = list.getBoundingClientRect()
    const tabBox = active.getBoundingClientRect()
    if (tabBox.left < box.left) list.scrollLeft += tabBox.left - box.left
    else if (tabBox.right > box.right) list.scrollLeft += tabBox.right - box.right
  }, [tab])
  return (
    <Tabs
      data-glass-area="reader"
      value={tab}
      onValueChange={(value) => onTabChange(value as ReaderTab)}
      className={cn('reader-panel relative min-h-0 gap-0 border-l border-glass-border', glass)}
    >
      <PanelResizeHandle limits={READER_PANEL} width={width} onWidthChange={onWidthChange} />
      <TabsList ref={listRef} id="reader-panel-tabs" className="mx-4 mt-3 w-auto justify-start overflow-x-auto">
        <TabsTrigger value="notes">Notes</TabsTrigger>
        <TabsTrigger value="chat">Chat</TabsTrigger>
        <TabsTrigger value="data">Data</TabsTrigger>
        <TabsTrigger value="similar">Similar</TabsTrigger>
        <TabsTrigger value="references">References</TabsTrigger>
        <TabsTrigger value="evidence">Evidence</TabsTrigger>
        <TabsTrigger value="lens">Lens</TabsTrigger>
        <TabsTrigger value="pass1">First pass</TabsTrigger>
        <TabsTrigger value="quiz">Quiz</TabsTrigger>
        <TabsTrigger value="pass3">Third pass</TabsTrigger>
      </TabsList>
      <TabsContent value="notes" forceMount className={panel}>
        {notes}
      </TabsContent>
      <TabsContent value="chat" forceMount className={panel}>
        {chat}
      </TabsContent>
      <TabsContent value="data" forceMount className={panel}>
        {data}
      </TabsContent>
      <TabsContent value="similar" forceMount className={panel}>
        {similar}
      </TabsContent>
      <TabsContent value="references" forceMount className={panel}>
        {references}
      </TabsContent>
      <TabsContent value="evidence" forceMount className={panel}>
        {evidence}
      </TabsContent>
      <TabsContent value="lens" forceMount className={panel}>
        {lens}
      </TabsContent>
      <TabsContent value="pass1" forceMount className={panel}>
        {pass1}
      </TabsContent>
      <TabsContent value="quiz" forceMount className={panel}>
        {quiz}
      </TabsContent>
      <TabsContent value="pass3" forceMount className={panel}>
        {pass3}
      </TabsContent>
    </Tabs>
  )
}
