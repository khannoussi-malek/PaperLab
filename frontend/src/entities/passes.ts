import type { Paper } from './papers'

export type Triage = 'keep' | 'later' | 'drop'
export const LEVELS = [
  { value: 0, label: 'None yet' }, { value: 1, label: 'Pass 1' }, { value: 2, label: 'Pass 2' }, { value: 3, label: 'Pass 3' },
] as const
export const TRIAGES = [
  { value: 'keep', label: 'Keep', chip: 'Keep' },
  { value: 'later', label: 'Later', chip: 'Later' },
  { value: 'drop', label: 'Drop', chip: 'Dropped' },
] as const
export const UNDECIDED_LABEL = 'Not decided'

/** One row of PASSES. `noteKind` is the kind of note that is this pass's exit test. */
export type Pass = {
  pass: 1 | 2 | 3
  heading: string
  steps: string[]
  doneWhen: string
  fiveCs?: string[] // pass 1 only: the five questions under "Done when"
  then?: string // pass 1 only: the decision line
  noteKind: 'five_cs' | 'summary' | 'reconstruction'
  references: boolean // shows Open References
}

export const PASSES: readonly Pass[] = [
  {
    pass: 1,
    heading: 'Pass 1 · 5–10 minutes',
    steps: [
      'Read the title, the abstract and the introduction.',
      'Read the section and sub-section headings, and nothing else.',
      'Read the conclusion.',
      'Glance over the references and note the ones you’ve already read.',
    ],
    doneWhen: 'Done when you can answer the five Cs:',
    fiveCs: [
      'Category: what type of paper is it?',
      'Context: which papers is it related to, and what theory does it build on?',
      'Correctness: do its assumptions look valid?',
      'Contributions: what are its main contributions?',
      'Clarity: is it well written?',
    ],
    then: 'Then decide: Keep, Later or Drop.',
    noteKind: 'five_cs',
    references: true,
  },
  {
    pass: 2,
    heading: 'Pass 2 · about an hour',
    steps: [
      'Read one section or figure at a time, skipping the proofs, and only then answer a question on it.',
      'Check the figures: are the axes labelled, are there error bars, do the results support the conclusions?',
      'Compare it with your related papers.',
      'Mark the references you haven’t read To read.',
    ],
    doneWhen: 'Done when you can summarise its main thrust, with the evidence for it, to someone else.',
    noteKind: 'summary',
    references: true,
  },
  {
    pass: 3,
    heading: 'Pass 3 · 1–5 hours',
    steps: [
      'Rebuild the work without looking at it, from the authors’ assumptions, then compare yours with theirs. Stuck? Ask Chat with the skill “Hint, not the answer”.',
      'Challenge every assumption.',
      'Note ideas for future work.',
    ],
    doneWhen: 'Done when you can rebuild its structure from memory and name its strong and weak points, its implicit assumptions and its missing citations.',
    noteKind: 'reconstruction',
    references: false,
  },
]

/** The next pass to work towards, or null once every pass is finished. */
export const nextPass = (level: number): Pass | null => PASSES[level] ?? null

/** The library/toolbar chip's text: null at the normal state (pass 0, undecided), so nothing shows. */
export function readingChip(pass: number, triage: Triage | null): string | null {
  const level = pass > 0 ? `Pass ${pass}` : null
  const decision = triage ? TRIAGES.find((t) => t.value === triage)!.chip : null
  return level && decision ? `${level} · ${decision}` : level ?? decision
}

export type ReadingFilter = 'all' | 'unread' | 'keep' | 'later' | 'drop'
export const READING_FILTERS = [
  { value: 'all', label: 'All papers' }, { value: 'unread', label: 'Not read yet' },
  { value: 'keep', label: 'Keep' }, { value: 'later', label: 'Later' }, { value: 'drop', label: 'Dropped' },
] as const

/** Q1 (b), the owner's answer (D177): "unread" is pass 0 and not dropped — a paper decided is no longer waiting. */
export function matchesReading(paper: { reading_pass: number; triage: Triage | null }, filter: ReadingFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'unread') return paper.reading_pass === 0 && paper.triage !== 'drop'
  return paper.triage === filter
}

/** What the library says when the filter (and maybe a search) leaves nothing: how notes get there, never blank. */
export function emptyListText(query: string, filter: ReadingFilter): string {
  if (query.trim()) {
    const label = READING_FILTERS.find((f) => f.value === filter)!.label
    return `No papers match “${query.trim()}”` + (filter === 'all' ? '' : ` in ${label}`)
  }
  return { all: 'No unread papers.', unread: 'No unread papers.', keep: 'No papers marked Keep.', later: 'No papers marked Later.', drop: 'No dropped papers.' }[filter]
}

/** Whether a reading-path run (marks, nuggets) can start: the paper has its full text and is ready. */
export const canMark = (paper: Pick<Paper, 'has_pdf' | 'status'> | undefined): boolean => paper?.has_pdf === true && paper.status === 'ready'

/** The Read step a reader opens on: the pass after the last one they marked done (D118: only their own clicks). */
export function nextStep(readingPass: number): 'pass1' | 'quiz' | 'pass3' {
  return readingPass <= 0 ? 'pass1' : readingPass === 1 ? 'quiz' : 'pass3'
}
