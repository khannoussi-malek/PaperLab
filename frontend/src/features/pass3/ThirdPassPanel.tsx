import type { ReactNode } from 'react'
import type { Paper, PaperMark } from '@/entities'
import { MoreFold } from '@/components/MoreFold'
import { HandoutButton } from './HandoutButton'
import { LaterWorkSection } from './LaterWorkSection'
import { LinksSection } from './LinksSection'
import { NuggetsSection } from './NuggetsSection'
import { OpenProblemsSection } from './OpenProblemsSection'
import { ReadingTallySection } from './ReadingTallySection'

type Props = {
  paperId: string
  paper: Paper | undefined
  onJump: (mark: PaperMark) => void
  /** Opens a note of kind Nugget, to type or dictate. */
  onWriteNugget: () => void
  /** More for this pass, after the panel's own extras (the Read tab's guide). */
  more?: ReactNode
  /** The pass's end: self check and Mark pass done. */
  footer?: ReactNode
}

/** The reader's Third pass tab: the reader turns the paper into pieces they keep, one at a time. */
export function ThirdPassPanel({ paperId, paper, onJump, onWriteNugget, more, footer }: Props) {
  return (
    <aside aria-label="Third pass" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-3 pb-4">
      <p className="text-sm text-muted-foreground">Turn what you read into pieces you can reuse. Nothing is kept until you keep it.</p>
      <NuggetsSection paperId={paperId} paper={paper} onJump={onJump} onWrite={onWriteNugget} />
      <MoreFold>
        <HandoutButton paperId={paperId} />
        <LinksSection paperId={paperId} paper={paper} />
        <OpenProblemsSection paperId={paperId} paper={paper} />
        <LaterWorkSection paperId={paperId} />
        <ReadingTallySection paperId={paperId} />
        {more}
      </MoreFold>
      {footer}
    </aside>
  )
}
