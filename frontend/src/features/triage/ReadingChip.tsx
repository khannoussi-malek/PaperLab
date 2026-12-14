import { BookOpenCheck } from 'lucide-react'
import type { Paper } from '@/entities'
import { readingChip } from '@/entities/passes'
import { Button } from '@/components/ui/button'

/** The toolbar's reading status ("Pass 1 · Keep"); opens the Read tab, where the passes are set. */
export function ReadingChip({ paper, onOpen }: { paper: Paper; onOpen: () => void }) {
  const text = readingChip(paper.reading_pass, paper.triage) ?? 'Not started'
  return (
    // The word "Reading" shows too: "Not started" alone didn't say what hadn't started.
    <Button variant="ghost" size="sm" className="shrink-0" onClick={onOpen}>
      <BookOpenCheck aria-hidden />
      <span className="max-md:sr-only">Reading: {text}</span>
    </Button>
  )
}
