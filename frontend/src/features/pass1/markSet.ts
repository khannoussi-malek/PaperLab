import type { MarkCategory } from '@/entities'

export type MarkSetEntry = { key: MarkCategory; label: string; color: string }

// Four hues from design-system/MASTER.md, none violet (violet means AI). Each is also named by its label, so colour is never the only signal.
export const MARK_SET: readonly MarkSetEntry[] = [
  { key: 'question', label: 'Research question', color: '#2563eb' }, // primary
  { key: 'claim', label: 'Claim', color: '#fb923c' }, // highlight Orange
  { key: 'evidence', label: 'Evidence', color: '#15803d' }, // included green
  { key: 'assumption', label: 'Assumption', color: '#f472b6' }, // highlight Pink
]

const entry = (key: MarkCategory): MarkSetEntry => MARK_SET.find((mark) => mark.key === key) ?? MARK_SET[0]

export const markLabel = (key: MarkCategory): string => entry(key).label
export const markColor = (key: MarkCategory): string => entry(key).color
