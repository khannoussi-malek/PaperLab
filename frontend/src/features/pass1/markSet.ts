import type { MarkCategory } from '@/entities'

export type MarkSetEntry = { key: MarkCategory; label: string; color: string }

// Four hues, none violet (violet means AI), each at least 3:1 against white so a 2 px line reads (WCAG non-text contrast).
// Each is also named by its label, so colour is never the only signal.
export const MARK_SET: readonly MarkSetEntry[] = [
  { key: 'question', label: 'Research question', color: '#2563eb' }, // primary
  { key: 'claim', label: 'Claim', color: '#c2410c' }, // orange-700
  { key: 'evidence', label: 'Evidence', color: '#15803d' }, // included green
  { key: 'assumption', label: 'Assumption', color: '#be185d' }, // pink-700
]

const entry = (key: MarkCategory): MarkSetEntry => MARK_SET.find((mark) => mark.key === key) ?? MARK_SET[0]

export const markLabel = (key: MarkCategory): string => entry(key).label
export const markColor = (key: MarkCategory): string => entry(key).color
