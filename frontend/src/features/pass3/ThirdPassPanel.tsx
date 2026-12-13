import type { ReactNode } from 'react'
import type { Paper, PaperMark } from '@/entities'
import { MoreFold } from '@/components/MoreFold'
import { HandoutButton } from './HandoutButton'
import { LaterWorkSection } from './LaterWorkSection'
import { NuggetsSection } from './NuggetsSection'
import { OpenProblemsSection } from './OpenProblemsSection'
import { ReadingTallySection } from './ReadingTallySection'

type Props = {
  paperId: string
  paper: Paper | undefined
  onJump: (mark: PaperMark) => void
  /** Opens a note of kind Nugget, to type or dictate. */
  onWriteNugget: () => void
  /** The rebuild's self check: the pass starts with it, and takes most of its time there. */
  rebuild?: ReactNode
  /** Ends the fold, after the panel's own extras (the Read tab's guide). */
  more?: ReactNode
  /** The pass's end: Mark pass done. */
  footer?: ReactNode
}

/** The reader's Third pass: rebuild the paper, then keep pieces of it one at a time; open problems and the handout build on those. */
export function ThirdPassPanel({ paperId, paper, onJump, onWriteNugget, rebuild, more, footer }: Props) {
  return (
    <aside aria-label="Third pass" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-3 pb-4">
      <div>
        <p className="text-sm text-muted-foreground">Rebuild the paper without looking at it. Then keep the pieces you can reuse.</p>
        {rebuild}
      </div>
      <NuggetsSection paperId={paperId} paper={paper} onJump={onJump} onWrite={onWriteNugget} />
      <MoreFold label="More: open problems, handout, guide">
        <OpenProblemsSection paperId={paperId} paper={paper} />
        <LaterWorkSection paperId={paperId} />
        <HandoutButton paperId={paperId} />
        <ReadingTallySection paperId={paperId} />
        {more}
      </MoreFold>
      {footer}
    </aside>
  )
}
