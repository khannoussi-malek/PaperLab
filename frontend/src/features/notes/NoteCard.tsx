import { Check, ChartColumn, Copy, EllipsisVertical, Files, Palette, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { Note, NoteKind } from '@/entities'
import { usePapers } from '@/services/queries'
import { isFresh, slideUpIn } from '@/components/motion'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { copyText } from '@/lib/clipboard'
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card'
import { glass } from '@/components/glass'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Textarea } from '@/components/ui/textarea'
import { noteHref } from '@/router/route'
import { cn } from '@/lib/utils'
import { AttachChartDialog } from './AttachChartDialog'
import { EditPapersDialog } from './EditPapersDialog'
import { HighlightColorPicker } from './HighlightColorPicker'
import { KindSelect } from './KindSelect'
import { KIND_LABEL, swapTemplate } from './noteKinds'
import { NoteCharts } from './NoteCharts'
import { ProvenanceBadge } from '@/components/ProvenanceBadge'
import { HowThisWasMade } from '@/features/chat/HowThisWasMade'

type Props = {
  note: Note
  /** The paper the card is shown on (the reader). Without one (the Notes page), the card shows the note's papers as
   * links instead of a quote and a page. */
  paperId?: string
  active?: boolean
  /** The hover card's version: no quote or page link (the highlight is right there), and not an `article.note`. */
  compact?: boolean
  startEditing?: boolean
  onSelect?: () => void
  onUpdate: (body: string, kind?: NoteKind | null) => Promise<boolean>
  /** Edit mode also changes the note's kind (the reader's panel). */
  editKind?: boolean
  /** Rendered after the footer, inside the card. */
  check?: ReactNode
  onColorChange: (hex: string) => Promise<boolean>
  onDelete: () => Promise<void>
  /** Told the note's id and whether it's editing, whenever editing starts or stops, and "stopped" on unmount. */
  onEditingChange?: (noteId: string, editing: boolean) => void
  /** Told the saved note after its papers change: the reader says so when it left this paper. */
  onPapersSaved?: (note: Note) => void
  className?: string
}

export function NoteCard({
  note,
  paperId,
  active = false,
  compact = false,
  startEditing = false,
  onSelect,
  onUpdate,
  editKind = false,
  check,
  onColorChange,
  onDelete,
  onEditingChange,
  onPapersSaved,
  className,
}: Props) {
  const [editing, setEditing] = useState(startEditing)
  const [body, setBody] = useState(note.body)
  const [kind, setKind] = useState<NoteKind | null>(note.kind ?? null)
  const [attachingChart, setAttachingChart] = useState(false)
  const [editingPapers, setEditingPapers] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)
  const anchor = paperId === undefined ? undefined : note.anchors.find((a) => a.paper_id === paperId)

  useEffect(() => {
    onEditingChange?.(note.id, editing)
    return () => onEditingChange?.(note.id, false)
  }, [editing, note.id, onEditingChange])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  async function copyQuote(quote: string) {
    try {
      await copyText(quote)
      setCopyError(null)
      setCopied(true)
    } catch (error) {
      setCopied(false)
      setCopyError(error instanceof Error ? error.message : 'Could not copy.')
    }
  }

  async function save() {
    if (await (editKind ? onUpdate(body, kind) : onUpdate(body))) setEditing(false)
  }

  function cancel() {
    setBody(note.body)
    setKind(note.kind ?? null)
    setEditing(false)
  }

  const Root = compact ? 'div' : 'article'
  return (
    <Root className={compact ? 'hover-note' : cn('note', isFresh(note.created_at) && slideUpIn)} data-note-id={note.id}>
      {/* Provenance is never subtle: every note shows a badge, and AI text gets its own background. */}
      <Card
        size="sm"
        className={cn(
          'bg-glass-strong ring-glass-border',
          note.provenance !== 'human' && 'bg-provenance-llm-surface',
          active && 'ring-2 ring-primary',
          className,
        )}
      >
        <CardHeader className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <ProvenanceBadge provenance={note.provenance} />
            {note.kind && (
              <Badge variant="outline" className="note-kind">
                {KIND_LABEL[note.kind]}
              </Badge>
            )}
          </div>
          {!compact && anchor && (
            <Button variant="link" size="xs" onClick={onSelect}>
              p. {anchor.page}
            </Button>
          )}
        </CardHeader>

        <CardContent className="flex flex-col gap-2">
          {paperId === undefined && <NotePapers note={note} />}
          {note.kind === 'qa' && <p className="text-xs text-muted-foreground">Questions asked by the quiz; answers are yours.</p>}
          {!compact && anchor && (
            // Two lines are enough to recognise the passage; the rest is in the title and on the highlight itself.
            <blockquote
              className="line-clamp-2 cursor-pointer border-l-2 pl-2 text-muted-foreground"
              title={anchor.quoted_text}
              onClick={onSelect}
            >
              {anchor.quoted_text}
            </blockquote>
          )}
          {editing && editKind && (
            <KindSelect
              value={kind}
              onChange={(next) => {
                setBody(swapTemplate(body, kind, next))
                setKind(next)
              }}
            />
          )}
          {editing ? (
            <Textarea
              autoFocus
              aria-label="Edit note"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && cancel()}
            />
          ) : note.body ? (
            <p className={cn('whitespace-pre-wrap', compact && 'line-clamp-6')}>{note.body}</p>
          ) : (
            compact &&
            anchor && (
              <p className="line-clamp-2 text-muted-foreground" title={anchor.quoted_text}>
                {anchor.quoted_text}
              </p>
            )
          )}
          {!compact && <NoteCharts note={note} />}
          {!compact && note.provenance !== 'human' && <HowThisWasMade noteId={note.id} />}
        </CardContent>

        <CardFooter className="flex-wrap justify-end gap-2">
          <span className="sr-only" role="status">
            {copied ? 'Quote copied.' : ''}
          </span>
          {copyError && (
            <p role="alert" className="mr-auto text-xs text-destructive">
              {copyError}
            </p>
          )}
          {editing ? (
            <>
              <Button variant="ghost" size="sm" onClick={cancel}>
                Cancel
              </Button>
              <Button size="sm" onClick={() => void save()}>
                Save
              </Button>
            </>
          ) : (
            <>
              {anchor?.quoted_text && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Copy quote"
                  onClick={() => void copyQuote(anchor.quoted_text)}
                >
                  {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Note actions">
                    <EllipsisVertical aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className={cn(glass, 'bg-glass-strong ring-glass-border')}>
                  {!compact && (
                    <DropdownMenuItem onSelect={() => setAttachingChart(true)}>
                      <ChartColumn aria-hidden />
                      Attach chart
                    </DropdownMenuItem>
                  )}
                  {!compact && (
                    <DropdownMenuItem onSelect={() => setEditingPapers(true)}>
                      <Files aria-hidden />
                      Papers
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <Palette aria-hidden />
                      Colour
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className={cn(glass, 'bg-glass-strong p-2 ring-glass-border')}>
                      <HighlightColorPicker value={note.color} onChange={(hex) => void onColorChange(hex)} />
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuItem variant="destructive" onSelect={() => void onDelete()}>
                    <Trash2 aria-hidden />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </CardFooter>
        {check}
      </Card>
      {!compact && <AttachChartDialog note={note} open={attachingChart} onOpenChange={setAttachingChart} />}
      {editingPapers && (
        <EditPapersDialog note={note} onClose={() => setEditingPapers(false)} onSaved={onPapersSaved} />
      )}
    </Root>
  )
}

/** The note's papers as links to the reader focused on the note, or "No paper" (D95). */
function NotePapers({ note }: { note: Note }) {
  const papers = usePapers()
  if (note.paper_ids.length === 0) return <p className="text-xs text-muted-foreground">No paper</p>
  const titles = new Map((papers.data ?? []).map((paper) => [paper.id, paper.title]))
  return (
    <ul aria-label="Linked papers" className="flex flex-wrap gap-1">
      {note.paper_ids.map((paperId) => (
        <li key={paperId} className="min-w-0">
          <a
            href={noteHref(paperId, note.id)}
            title={titles.get(paperId)}
            className="note-paper block max-w-60 truncate rounded-full bg-muted px-2 py-0.5 text-xs text-foreground outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {titles.get(paperId) ?? 'Loading…'}
          </a>
        </li>
      ))}
    </ul>
  )
}
