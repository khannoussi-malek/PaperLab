import type { Paper, QuizRound, Section } from '@/entities'

/** Back matter is never quizzed; everything else keeps its reading order. */
export const quizSections = <T extends Pick<Section, 'role'>>(sections: T[]): T[] => sections.filter((section) => section.role !== 'back')

/** Why the Quiz tab has nothing to show yet, or null when it can run. */
export function quizEmptyText(paper: Pick<Paper, 'status'> | undefined, hasPdf: boolean, sections: Pick<Section, 'role'>[]): string | null {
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
