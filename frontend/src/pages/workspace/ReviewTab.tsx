import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { StepLine, type Counts } from '@/features/workspaces/WorkspaceTabBar'
import { REVIEW_STEPS, WORKSPACE_TABS, countText, tabAriaLabel, type ReviewStep } from '@/features/workspaces/workspaceTabs'
import type { WorkspaceTab } from '@/router/route'

const TREE = WORKSPACE_TABS.find((tab) => tab.value === 'tree')!
const STEP_ONE = REVIEW_STEPS.find((step) => step.value === 'search')!

type Props = {
  tab: WorkspaceTab
  onTabChange: (tab: WorkspaceTab) => void
  counts: Counts
  /** One panel per step, plus the snowball tree, which is a second view of step 1. */
  panels: Record<ReviewStep | 'tree', ReactNode>
}

// The search, screening and PRISMA panels each root a bounded `flex min-h-0 flex-1 flex-col` layout (HitTable
// virtualizes inside it), so every panel here passes the bounded height down rather than scrolling itself.
const bounded = 'flex min-h-0 flex-1 flex-col overflow-hidden text-base'
const scrolls = 'min-h-0 flex-1 overflow-auto text-base'
const FILLS: Record<ReviewStep, string> = { search: bounded, acquisition: scrolls, screening: bounded, reading: scrolls, prisma: bounded }

/** The systematic review: a step bar over its five steps, one shown at a time. Every step stays mounted (as the
 * tabs did before), so each keeps its state; the tree mounts only while shown, as before. */
export function ReviewTab({ tab, onTabChange, counts, panels }: Props) {
  const tree = tab === 'tree'
  const shown: ReviewStep = tree ? 'search' : (REVIEW_STEPS.find((step) => step.value === tab)?.value as ReviewStep | undefined) ?? 'search'
  const current = REVIEW_STEPS.find((step) => step.value === shown)!
  const bar = useRef<HTMLDivElement>(null)
  // On a narrow screen the bar scrolls sideways: bring the chosen step into view. Braces, so nothing is returned:
  // Chrome's scrollIntoView gives back a promise, which React would take for a clean-up function and crash on.
  useLayoutEffect(() => {
    bar.current?.querySelector<HTMLElement>('[data-state="active"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [shown])
  return (
    <Tabs value={shown} onValueChange={(value) => onTabChange(value as ReviewStep)} className="min-h-0 flex-1 gap-2">
      {/* A stepper, not a second row of tabs: a numbered circle, the name, and the count in words. */}
      <TabsList ref={bar} variant="line" aria-label="Review steps" className="h-auto max-w-full justify-start gap-1 overflow-x-auto">
        {REVIEW_STEPS.map((meta) => {
          const count = countText(meta, counts[meta.value])
          return (
            <TabsTrigger key={meta.value} value={meta.value} aria-label={tabAriaLabel(meta, counts[meta.value])} title={[meta.label, count].filter(Boolean).join(' · ')} className="group/step min-h-11 shrink-0 gap-2 px-2 md:min-h-9">
              <span data-step-number aria-hidden className={cn('grid size-5 place-items-center rounded-full border text-xs tabular-nums', 'group-data-[state=active]/step:border-primary group-data-[state=active]/step:bg-primary group-data-[state=active]/step:text-primary-foreground')}>
                {meta.step}
              </span>
              {/* Below lg five names don't fit: the other steps are just their numbered circles. */}
              <span data-step-words className="hidden items-baseline gap-2 lg:inline-flex max-lg:group-data-[state=active]/step:inline-flex">
                {meta.label}
                {count ? <span aria-hidden className="text-xs font-normal text-muted-foreground">{count}</span> : null}
              </span>
            </TabsTrigger>
          )
        })}
      </TabsList>
      {/* Step 1 has a view switch, and its line shares that row. */}
      {shown !== 'search' && <StepHint text={current.stepLine} />}
      {REVIEW_STEPS.map(({ value }) => {
        const step = value as ReviewStep
        return (
          <TabsContent key={step} value={step} forceMount hidden={shown !== step} className={FILLS[step]}>
            {step === 'search' ? <StepOne tree={tree} onTabChange={onTabChange} treeCount={counts.tree} results={panels.search} treeView={panels.tree} /> : panels[step]}
          </TabsContent>
        )
      })}
    </Tabs>
  )
}

const StepHint = ({ text }: { text: string }) => (
  <p className="min-w-0 text-sm text-muted-foreground">
    <StepLine text={text} />
  </p>
)

/** Step 1 shows the results, or the snowball tree: where each paper came from. */
function StepOne({ tree, onTabChange, treeCount, results, treeView }: { tree: boolean; onTabChange: (tab: WorkspaceTab) => void; treeCount?: number | string; results: ReactNode; treeView: ReactNode }) {
  return (
    <Tabs value={tree ? 'tree' : 'search'} onValueChange={(value) => onTabChange(value as WorkspaceTab)} className="min-h-0 flex-1 gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <TabsList aria-label="Step 1 view" className="h-7 text-xs">
        <TabsTrigger value="search">Results</TabsTrigger>
        <TabsTrigger value="tree" aria-label={tabAriaLabel(TREE, treeCount)}>
          Snowball tree
          {treeCount ? <Badge variant="secondary" aria-hidden>{treeCount.toLocaleString('en')}</Badge> : null}
        </TabsTrigger>
      </TabsList>
      <StepHint text={tree ? TREE.stepLine : STEP_ONE.stepLine} />
      </div>
      <TabsContent value="search" forceMount hidden={tree} className={bounded}>
        {results}
      </TabsContent>
      <TabsContent value="tree" className={bounded}>
        {treeView}
      </TabsContent>
    </Tabs>
  )
}
