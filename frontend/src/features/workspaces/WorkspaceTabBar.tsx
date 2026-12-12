import { TabPill } from '@/components/liquid-glass/TabPill'
import { PILL_LIST, PILL_TAB, useTabPill } from '@/components/liquid-glass/useTabPill'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Term } from '@/components/Term'
import { TOP_TABS, tabAriaLabel, type TabMeta, type TopTab } from './workspaceTabs'

export type Counts = Partial<Record<TabMeta['value'], number | string>>

/** The step line, with "PRISMA" explained wherever it appears. */
export function StepLine({ text }: { text: string }) {
  const [before, ...after] = text.split('PRISMA')
  if (!after.length) return <>{text}</>
  return (
    <>
      {before}
      <Term term="prisma">PRISMA</Term>
      {after.join('PRISMA')}
    </>
  )
}

/** The six top tabs, then one muted line saying what the active tab is for (a review step says its own, under its
 * step bar). Must sit inside <Tabs>. */
export function WorkspaceTabBar({ active, counts }: { active: TopTab; counts: Counts }) {
  const { listRef, thumbRef } = useTabPill(active)
  const current = TOP_TABS.find((tab) => tab.value === active)
  return (
    <div className="flex flex-col gap-2">
      <TabsList
        ref={listRef}
        aria-label="Workspace"
        className={cn(
          PILL_LIST,
          'h-auto min-w-0 max-w-full justify-start gap-1 overflow-x-auto max-md:[mask-image:linear-gradient(to_right,transparent,black_1rem,black_calc(100%-1rem),transparent)]',
        )}
      >
        <TabPill thumbRef={thumbRef} />
        {TOP_TABS.map((meta) => {
          const count = counts[meta.value]
          return (
            <TabsTrigger key={meta.value} value={meta.value} aria-label={tabAriaLabel(meta, count)} className={cn('min-h-11 shrink-0 md:min-h-0', PILL_TAB)}>
              {meta.label}
              {count ? <Badge variant="secondary" aria-hidden>{count.toLocaleString('en')}</Badge> : null}
            </TabsTrigger>
          )
        })}
      </TabsList>
      {current && current.value !== 'review' && (
        <p className="text-sm text-muted-foreground max-w-prose">
          <StepLine text={current.stepLine} />
        </p>
      )}
    </div>
  )
}
