import { reasonLabel } from '@/entities/hitReasons'
import type { HistoryItem } from '@/entities/history'

const STATUS_WORDS: Record<string, string> = { relevant: 'relevant', maybe: 'maybe', not_relevant: 'not relevant' }
const PDF_WORDS: Record<string, string> = { manual: ' (uploaded)', imported: ' (found)' }
/** Where an entry was imported from, said after the line. */
const SOURCE_WORDS: Record<string, string> = { package: ' (from an imported workspace)', zotero: ' (from Zotero)' }

/** Who did it, as a line starts: "You", a name, or "Someone" when the name is not known. */
const who = (item: HistoryItem) => (item.is_me ? 'You' : (item.who ?? 'Someone'))

/** The same act in three voices: the person's ("You …"), Claude's (which is for you) and a background job's (passive). */
function said(item: HistoryItem, words: { verb: string; job: string }): string {
  if (item.made_by === 'automatic') return `${words.job} by a background job`
  if (item.made_by === 'claude') return `Claude ${words.verb} for you`
  return `${who(item)} ${words.verb}`
}

function decisionWords(item: HistoryItem): { verb: string; job: string } {
  if (item.status == null) return { verb: 'cleared the decision', job: 'Cleared the decision' }
  if (item.kind === 'decision.full_text') {
    const word = item.status === 'include' ? 'included' : 'excluded'
    return { verb: `${word} it after reading`, job: `${word[0].toUpperCase()}${word.slice(1)} after reading` }
  }
  const status = STATUS_WORDS[item.status] ?? item.status
  if (item.accepted_ai) return { verb: `accepted the AI suggestion (${item.accepted_ai}): ${status}`, job: `Marked ${status}` }
  return { verb: `marked it ${status}`, job: `Marked ${status}` }
}

function membershipWords(item: HistoryItem, added: boolean): { verb: string; job: string } {
  if (!item.workspace) {
    return added
      ? { verb: 'added it to a workspace that was deleted', job: 'Added to a workspace that was deleted' }
      : { verb: 'removed it from a workspace that was deleted', job: 'Removed from a workspace that was deleted' }
  }
  return added
    ? { verb: `added it to ${item.workspace}`, job: `Added to ${item.workspace}` }
    : { verb: `removed it from ${item.workspace}`, job: `Removed from ${item.workspace}` }
}

const NOTE_WORDS: Record<string, { verb: string; job: string }> = {
  'note.created': { verb: 'added a note', job: 'A note was added' },
  'note.edited': { verb: 'edited a note', job: 'A note was edited' },
  'note.deleted': { verb: 'deleted a note', job: 'A note was deleted' },
}

/** The line itself, without the source, the erased mark or the workspace name (the list shows those). */
function eventLine(item: HistoryItem): string {
  if (item.kind === 'note.before') return 'Your note at that time'
  if (item.kind === 'pdf.added') return `PDF added${PDF_WORDS[item.source ?? ''] ?? ''}`
  if (item.kind === 'paper.added' || item.kind === 'paper.removed') {
    return said(item, membershipWords(item, item.kind === 'paper.added'))
  }
  if (item.kind.startsWith('decision.')) {
    const reason = item.reason ? `: ${reasonLabel(item.reason).toLowerCase()}` : ''
    return said(item, decisionWords(item)) + reason
  }
  return said(item, NOTE_WORDS[item.kind])
}

/** One history line, in words (no dates, names of workspaces or quotes: the list shows those beside it). */
export function historyLine(item: HistoryItem): string {
  return eventLine(item) + (SOURCE_WORDS[item.source ?? ''] ?? '')
}
