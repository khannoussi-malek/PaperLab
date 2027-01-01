import { expect, test } from 'vitest'
import type { HistoryItem } from '@/entities/history'
import { historyLine } from './historyText'

const full = (over: Partial<HistoryItem>): HistoryItem => ({
  id: 'h1', at: '2026-10-14T12:00:00Z', who: null, is_me: false, made_by: 'person', accepted_ai: null,
  kind: 'decision.first', workspace: null, status: null, reason: null, note: null, text: null, source: null,
  before_history: false, ...over,
})

test.each([
  [{ kind: 'decision.first', status: 'relevant', is_me: true }, 'You marked it relevant'],
  [{ kind: 'decision.first', status: 'not_relevant', reason: 'wrong_topic', is_me: true }, 'You marked it not relevant: wrong topic'],
  [{ kind: 'decision.first', status: null, is_me: true }, 'You cleared the decision'],
  [{ kind: 'decision.first', status: 'relevant', is_me: true, made_by: 'claude' }, 'Claude marked it relevant for you'],
  [{ kind: 'decision.first', status: 'relevant', is_me: true, accepted_ai: 'qwen3:8b' }, 'You accepted the AI suggestion (qwen3:8b): relevant'],
  [{ kind: 'decision.full_text', status: 'exclude', reason: 'no control group', is_me: true }, 'You excluded it after reading: no control group'],
  [{ kind: 'note.deleted', is_me: true }, 'You deleted a note'],
  [{ kind: 'note.deleted', is_me: false, who: 'Sara' }, 'Sara deleted a note'],
  [{ kind: 'paper.added', workspace: 'SLR', is_me: true, made_by: 'automatic' }, 'Added to SLR by a background job'],
  [{ kind: 'pdf.added', source: 'manual' }, 'PDF added (uploaded)'],
])('%o reads as %s', (item, line) => expect(historyLine(full(item as Partial<HistoryItem>))).toBe(line))

test.each([
  [{ kind: 'decision.first', status: 'maybe', is_me: true }, 'You marked it maybe'],
  [{ kind: 'decision.first', status: 'not_relevant', reason: 'wrong_topic', who: 'Sara' }, 'Sara marked it not relevant: wrong topic'],
  [{ kind: 'decision.first', status: null, who: null }, 'Someone cleared the decision'],
  [{ kind: 'decision.first', status: 'relevant', made_by: 'automatic' }, 'Marked relevant by a background job'],
  [{ kind: 'decision.full_text', status: 'include', is_me: true }, 'You included it after reading'],
  [{ kind: 'decision.full_text', status: 'exclude', is_me: true }, 'You excluded it after reading'],
  [{ kind: 'note.created', is_me: true }, 'You added a note'],
  [{ kind: 'note.created', made_by: 'automatic' }, 'A note was added by a background job'],
  [{ kind: 'note.created', made_by: 'claude', is_me: true }, 'Claude added a note for you'],
  [{ kind: 'note.edited', is_me: true }, 'You edited a note'],
  [{ kind: 'note.before', is_me: true }, 'Your note at that time'],
  [{ kind: 'paper.added', workspace: null, is_me: true }, 'You added it to a workspace that was deleted'],
  [{ kind: 'paper.added', workspace: 'SLR', is_me: true, source: 'package' }, 'You added it to SLR (from an imported workspace)'],
  [{ kind: 'paper.removed', workspace: 'SLR', is_me: true }, 'You removed it from SLR'],
  [{ kind: 'paper.removed', workspace: 'SLR', made_by: 'claude', is_me: true }, 'Claude removed it from SLR for you'],
  [{ kind: 'paper.added', workspace: 'SLR', source: 'zotero', is_me: true }, 'You added it to SLR (from Zotero)'],
  [{ kind: 'pdf.added', source: 'imported' }, 'PDF added (found)'],
])('%o reads as %s', (item, line) => expect(historyLine(full(item as Partial<HistoryItem>))).toBe(line))
