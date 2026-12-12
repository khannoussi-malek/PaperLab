import type { ReactNode } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { ReaderTab } from '@/router/route'

type Step = 'pass1' | 'quiz' | 'pass3'
const STEPS: readonly { tab: Step; pass: number; label: string }[] = [
  { tab: 'pass1', pass: 1, label: 'First pass' },
  { tab: 'quiz', pass: 2, label: 'Second pass' },
  { tab: 'pass3', pass: 3, label: 'Third pass' },
]

type Props = {
  tab: ReaderTab
  onTabChange: (tab: ReaderTab) => void
  /** The passes the reader marked done (0–3): each done pass gets a tick. */
  readingPass: number
  pass1: ReactNode
  quiz: ReactNode
  pass3: ReactNode
}

/** The Read tab: the three passes of the reading method, one at a time. All three stay mounted, so a running AI job
 * keeps going while another pass is shown. */
export function ReadTab({ tab, onTabChange, readingPass, pass1, quiz, pass3 }: Props) {
  const shown: Step = tab === 'quiz' || tab === 'pass3' ? tab : 'pass1'
  const body: Record<Step, ReactNode> = { pass1, quiz, pass3 }
  return (
    <Tabs value={shown} onValueChange={(value) => onTabChange(value as Step)} className="min-h-0 flex-1 gap-0">
      {/* An edge under the passes: the pass below scrolls out of sight under a line, not straight into the tabs. */}
      <div className="border-b border-glass-border px-4 pt-3 pb-3">
      <TabsList aria-label="Passes" className="w-auto">
        {STEPS.map((step) => {
          const done = readingPass >= step.pass
          return (
            <TabsTrigger key={step.tab} value={step.tab} aria-label={done ? `${step.label}, done` : step.label}>
              <span aria-hidden className="tabular-nums text-muted-foreground">{done ? '✓' : step.pass}</span>
              {step.label}
            </TabsTrigger>
          )
        })}
      </TabsList>
      </div>
      {STEPS.map((step) => (
        <TabsContent key={step.tab} value={step.tab} forceMount hidden={shown !== step.tab} className="flex min-h-0 flex-1 flex-col text-base">
          {body[step.tab]}
        </TabsContent>
      ))}
    </Tabs>
  )
}
