import { useState } from 'react'
import type { Note, NoteKind, Paper } from '@/entities'
import { nextStep, PASSES, type Pass } from '@/entities/passes'
import type { ReaderTab } from '@/router/route'
import { ChatPanel } from '@/features/chat/ChatPanel'
import { DataPanel } from '@/features/datasets/DataPanel'
import { LensPanel } from '@/features/lenses/LensPanel'
import { ExitTestRow } from '@/features/checks/ExitTestRow'
import { QuizPanel } from '@/features/quiz/QuizPanel'
import { FirstPassPanel } from '@/features/pass1/FirstPassPanel'
import { LinksSection } from '@/features/pass3/LinksSection'
import { ThirdPassPanel } from '@/features/pass3/ThirdPassPanel'
import type { useLensReader } from '@/features/lenses/useLensReader'
import { SimilarTab } from '@/features/discovery/SimilarTab'
import { NotesPanel } from '@/features/notes/NotesPanel'
import { ReferencesTab } from '@/features/references/ReferencesTab'
import { EvidencePanel } from '@/features/evidence/EvidencePanel'
import { RightPanel } from '@/features/reader/RightPanel'
import { PassFooter } from '@/features/triage/PassFooter'
import { PassGuide } from '@/features/triage/PassGuide'
import type { NoteDraft } from '@/features/reader/selection'
import type { PdfRect } from '@/lib/coords'
import { scrollToElement, scrollToPage } from '@/features/reader/readerScroll'
import type { usePaperMarkLayer } from './usePaperMarkLayer'
import { ReadTab } from './ReadTab'

const STILL_EMBEDDING = 'Still preparing full search. Until it finishes, long papers answer from keyword matches.'

type Props = {
  paperId: string
  paper: Paper | undefined
  noPdf: boolean
  tab: ReaderTab
  showTab: (next: ReaderTab) => void
  panelWidth: number
  onWidthChange: (width: number) => void
  lensReader: ReturnType<typeof useLensReader>
  notes: Note[]
  draft: NoteDraft | null
  draftColor: string
  onDraftColorChange: (color: string) => void
  activeNoteId: string | null
  wholePaperDraft: { kind: NoteKind | null } | null
  movedToNotes: boolean
  onMovedToNotesChange: (moved: boolean) => void
  onNewPaperNote: () => void
  /** Opens the whole-paper composer with this kind, on the Notes tab (the toolbar's Write it). */
  onWriteNote: (kind: NoteKind) => void
  onCancelPaperNote: () => void
  onPaperNoteDirty: (dirty: boolean) => void
  onSavePaperNote: (body: string, kind: NoteKind | null) => Promise<boolean>
  onSaveDraft: (body: string, kind?: NoteKind | null, color?: string) => Promise<boolean>
  onCancelDraft: () => void
  onAddNumber: () => void
  onSelectNote: (note: Pick<Note, 'id'>) => void
  onShowPromotedNote: (note: Note) => void
  onUpdateNote: (note: Note, body: string, kind?: NoteKind | null) => Promise<boolean>
  onColorNote: (note: Note, color: string) => Promise<boolean>
  onDeleteNote: (note: Note) => Promise<void>
  onFlashChunk: (page: number, rects: PdfRect[]) => void
  paperMarks: ReturnType<typeof usePaperMarkLayer>
}

/** The reader's right-hand panel: Notes, Chat, Read (the three passes), Related (references, similar) and More (Data, Evidence). */
export function ReaderSidePanel(props: Props) {
  const { paperId, paper, noPdf, tab, showTab, panelWidth, onWidthChange, lensReader } = props
  const { notes, draft, draftColor, onDraftColorChange, activeNoteId, wholePaperDraft, movedToNotes, onMovedToNotesChange } = props
  const { onNewPaperNote, onWriteNote, onCancelPaperNote, onPaperNoteDirty, onSavePaperNote, onSaveDraft, onCancelDraft, onAddNumber } = props
  const { onSelectNote, onShowPromotedNote, onUpdateNote, onColorNote, onDeleteNote, onFlashChunk, paperMarks } = props
  // The Quiz tab's "Ask your own": the chat input takes the text, unsent, and its tab opens. A new nonce re-fills it.
  const [prefill, setPrefill] = useState<{ text: string; nonce: number }>()
  const askOwn = (text: string) => {
    setPrefill((current) => ({ text, nonce: (current?.nonce ?? 0) + 1 }))
    showTab('chat')
  }
  const showReferences = () => showTab('references')
  // One pass's extras and end: the guide goes in its fold, Mark pass done after it.
  const guide = (pass: Pass) => <PassGuide pass={pass} onOpenReferences={showReferences} />
  const footer = (pass: Pass) =>
    paper && <PassFooter paper={paper} pass={pass} onWriteNote={onWriteNote} onOpenNote={(id) => onSelectNote({ id })} />
  return (
    <RightPanel
      tab={tab}
      onTabChange={showTab}
      readDefault={nextStep(paper?.reading_pass ?? 0)}
      width={panelWidth}
      onWidthChange={onWidthChange}
      notes={
        <NotesPanel
          paperId={paperId}
          hasPdf={!noPdf}
          onCite={(source) => onFlashChunk(source.page, source.bbox ?? [])}
          hasAbstract={Boolean(paper?.abstract)}
          wholePaperDraft={wholePaperDraft}
          onNewPaperNote={onNewPaperNote}
          onCancelPaperNote={onCancelPaperNote}
          onPaperNoteDirty={onPaperNoteDirty}
          onSavePaperNote={onSavePaperNote}
          notes={notes}
          draft={draft}
          draftColor={draftColor}
          activeNoteId={activeNoteId}
          onDraftColorChange={onDraftColorChange}
          onSaveDraft={onSaveDraft}
          onCancelDraft={onCancelDraft}
          onAddNumber={onAddNumber}
          onSelectNote={onSelectNote}
          onUpdateNote={onUpdateNote}
          onColorNote={onColorNote}
          onDeleteNote={onDeleteNote}
          movedToNotes={movedToNotes}
          onPapersSaved={(saved) => onMovedToNotesChange(!saved.paper_ids.includes(paperId))}
        />
      }
      chat={
        <ChatPanel
          scope={{ kind: 'paper', id: paperId }}
          prefill={prefill}
          notice={paper?.status === 'embedding' ? STILL_EMBEDDING : undefined}
          // A cited passage flashes on its page, a cited abstract scrolls into view; a cited note is focused as if
          // picked in the Notes tab.
          onCite={(source) =>
            !('bbox' in source)
              ? onSelectNote({ id: source.note_id })
              : source.from_abstract
                ? scrollToElement('.paper-abstract', 'center')
                : source.replaced
                  ? scrollToPage(source.page)
                  : onFlashChunk(source.page, source.bbox ?? [])
          }
          onPromoted={onShowPromotedNote}
        />
      }
      data={<DataPanel paperId={paperId} onShowRegion={onFlashChunk} />}
      related={
        <ReferencesTab
          paperId={paperId}
          active={tab === 'references'}
          similar={<SimilarTab paperId={paperId} active={tab === 'similar'} />}
          showSimilar={tab === 'similar'}
          onShowSimilar={(on) => showTab(on ? 'similar' : 'references')}
        />
      }
      evidence={<EvidencePanel paperId={paperId} hasPdf={!noPdf} onShowRegion={onFlashChunk} />}
      read={
        <ReadTab
          tab={tab}
          onTabChange={showTab}
          readingPass={paper?.reading_pass ?? 0}
          pass1={
            <FirstPassPanel
              paperId={paperId}
              paper={paper}
              sections={lensReader.sections}
              focusRequest={paperMarks.focusRequest}
              active={tab === 'pass1'}
              onJump={paperMarks.jumpMark}
              onShowReferences={showReferences}
              more={
                <>
                  <h2 className="pt-2 text-sm font-semibold">Section by section</h2>
                  <LensPanel paperId={paperId} reader={lensReader} hasPdf={!noPdf} />
                  {guide(PASSES[0])}
                </>
              }
              footer={footer(PASSES[0])}
            />
          }
          quiz={
            <QuizPanel
              paperId={paperId}
              hasPdf={!noPdf}
              paper={paper}
              reader={lensReader}
              onJumpToChunk={lensReader.jumpToChunk}
              onAskYourOwn={askOwn}
              onShowReferences={showReferences}
              more={
                <>
                  <LinksSection paperId={paperId} paper={paper} />
                  {guide(PASSES[1])}
                </>
              }
              footer={footer(PASSES[1])}
            />
          }
          pass3={
            <ThirdPassPanel
              paperId={paperId}
              paper={paper}
              onJump={paperMarks.jumpMark}
              onWriteNugget={() => onWriteNote('nugget')}
              rebuild={<ExitTestRow paperId={paperId} pass={PASSES[2]} onWrite={onWriteNote} onOpen={(id) => onSelectNote({ id })} />}
              more={guide(PASSES[2])}
              footer={footer(PASSES[2])}
            />
          }
        />
      }
    />
  )
}
