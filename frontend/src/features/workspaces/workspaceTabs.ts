import type { WorkspaceTab } from '@/router/route'

/** The six tabs along the top: a review step's URL value opens the one "review" tab. */
export type TopTab = Exclude<WorkspaceTab, ReviewStep | 'tree'> | 'review'
export type ReviewStep = 'search' | 'acquisition' | 'screening' | 'reading' | 'prisma'

export type TabMeta = {
  value: WorkspaceTab | 'review'
  group: 'papers' | 'review'
  label: string
  step?: 1 | 2 | 3 | 4 | 5
  stepLine: string
}


/** Display order. Tab labels carry their step number; `tabAriaLabel` keeps the plain name first. */
export const WORKSPACE_TABS: readonly TabMeta[] = [
  { value: 'papers', group: 'papers', label: 'Papers', stepLine: 'The papers in this workspace. Add them from your library, upload PDFs, or find one by DOI or title.' },
  { value: 'notes', group: 'papers', label: 'Notes', stepLine: 'Every note on these papers, grouped by paper. Highlight a passage in the reader to add one.' },
  { value: 'chat', group: 'papers', label: 'Chat', stepLine: 'Ask questions across these papers and your notes. Answers cite the passages they use.' },
  { value: 'evidence', group: 'papers', label: 'Evidence', stepLine: "One row per paper. AI pulls out each study's design, sample, findings and limitations, with quotes you can check." },
  { value: 'write', group: 'papers', label: 'Write', stepLine: 'Write your own paper in LaTeX, cite these papers, and compile it to PDF.' },
  { value: 'search', group: 'review', label: 'Search & screen', step: 1, stepLine: 'Step 1 of 5. Search paper sources, then mark each result relevant or not from its title and abstract.' },
  { value: 'tree', group: 'review', label: 'Snowball tree', stepLine: 'How every paper reached this workspace: the search or paper that led to it, and whether it cites it or is cited by it.' },
  { value: 'acquisition', group: 'review', label: 'Get PDFs', step: 2, stepLine: 'Step 2 of 5. Relevant papers with no free PDF found. Get each one yourself and upload it.' },
  { value: 'screening', group: 'review', label: 'Full-text review', step: 3, stepLine: 'Step 3 of 5. Read each imported paper and decide whether it meets your criteria.' },
  { value: 'reading', group: 'review', label: 'Reading list', step: 4, stepLine: 'Step 4 of 5. The papers you included, in reading order.' },
  { value: 'prisma', group: 'review', label: 'PRISMA report', step: 5, stepLine: 'Step 5 of 5. The counts at each step, in the PRISMA 2020 flow, ready for your methods section.' },
]

const REVIEW: TabMeta = {
  value: 'review',
  group: 'review',
  label: 'Systematic review',
  stepLine: 'A systematic review in five steps, from the first search to the PRISMA report.',
}

/** Along the top: the five tabs for your papers, then "Systematic review", which holds the five steps. */
export const TOP_TABS: readonly TabMeta[] = [...WORKSPACE_TABS.filter((tab) => tab.group === 'papers'), REVIEW]

/** The review's step bar, in order. */
export const REVIEW_STEPS: readonly TabMeta[] = WORKSPACE_TABS.filter((tab) => tab.step)

/** Which top tab a URL value opens: every review step (and the snowball tree, a view of step 1) opens "review". */
export const topTab = (tab: WorkspaceTab): TopTab => (WORKSPACE_TABS.find((meta) => meta.value === tab)?.group === 'review' ? 'review' : (tab as TopTab))

const COUNT_NOUN: Partial<Record<TabMeta['value'], string>> = {
  search: 'to screen',
  papers: 'papers',
  notes: 'notes',
  tree: 'to snowball',
  acquisition: 'to fetch',
  screening: 'to review',
}

/** "Get PDFs, step 2 of 5, 12 to fetch": the plain name first, then the step, then the count when there is one. */
export function tabAriaLabel(meta: TabMeta, count?: number | string): string {
  const counted = countText(meta, count)
  return [meta.label, ...(meta.step ? [`step ${meta.step} of 5`] : []), ...(counted ? [counted] : [])].join(', ')
}

/** "12 to fetch", or nothing when there is no count or no word for it. */
export function countText(meta: TabMeta, count?: number | string): string | undefined {
  const noun = COUNT_NOUN[meta.value]
  return count && noun ? `${count.toLocaleString('en')} ${noun}` : undefined
}
