import type { Paper, QuizRound, Section } from '@/entities'

type Placed = Pick<Section, 'role' | 'title' | 'page'>

/** How far into the PDF the title and author lines can reach; a heading after that is a section, whatever its role. */
const FRONT_PAGES = 2

/**
 * The sections to read and be quizzed on, in reading order: no back matter, and no title or author lines, which the
 * PDF's headings list as sections before the abstract. Numbered headings are always sections. The untitled opening
 * stays when no heading says "abstract", because the abstract is then in it.
 */
export function quizSections<T extends Placed>(sections: T[]): T[] {
  const start = sections.findIndex(({ role }) => role === 'abstract' || role === 'intro')
  const isFront = ({ role, title, page }: T, index: number) =>
    index < start && role === 'other' && page <= FRONT_PAGES && (title === null ? sections[start].role === 'abstract' : !/^\s*\d/.test(title))
  return sections.filter((section, index) => section.role !== 'back' && !isFront(section, index))
}

/** Why the Quiz tab has nothing to show yet, or null when it can run. */
export function quizEmptyText(paper: Pick<Paper, 'status'> | undefined, hasPdf: boolean, sections: Placed[]): string | null {
  if (!hasPdf) return "Quiz needs the paper's full text."
  if (paper?.status === 'embedding') return 'Still processing this paper. Its sections appear here when it is ready.'
  if (quizSections(sections).length === 0) return 'No sections found in this paper.'
  return null
}

export const sectionTitle = (section: Pick<Section, 'title'>): string => section.title ?? 'Before the first heading'

const STEP_LABEL: Record<QuizRound['step'], string> = {
  problem: 'problem',
  why_hard: "why it's hard",
  key_idea: 'key idea',
  evidence: 'evidence',
  assumed: "what's assumed",
}
export const stepLabel = (step: QuizRound['step']): string => STEP_LABEL[step]

export type RoundState = 'skipped' | 'open' | 'checking-failed' | 'checked'

export function roundState(round: Pick<QuizRound, 'skipped' | 'answer' | 'check'>): RoundState {
  if (round.skipped) return 'skipped'
  if (round.check) return 'checked'
  return round.answer === null ? 'open' : 'checking-failed'
}

/** Save Q&A to notes is on while an answered round is not saved yet. */
export const canSaveNote = (rounds: Pick<QuizRound, 'answer' | 'saved'>[]): boolean => rounds.some((round) => round.answer !== null && !round.saved)

/** The chat input's text for "Ask your own": the section title, left open for the reader to finish. */
export const ownQuestionPrefill = (title: string): string => `About "${title}": `

/** The note on a round the quiz could only read in part. */
export const cutLabel = (round: Pick<QuizRound, 'cut'>): string | null => (round.cut ? 'This section is long; the quiz used its first part.' : null)
