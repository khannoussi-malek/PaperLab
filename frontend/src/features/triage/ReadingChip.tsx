import { BookOpenCheck } from 'lucide-react'
import type { Paper } from '@/entities'
import { readingChip } from '@/entities/passes'
import { Button } from '@/components/ui/button'

/** The toolbar's reading status ("Pass 1 · Keep"); opens the Read tab, where the passes are set. */
export function ReadingChip({ paper, onOpen }: { paper: Paper; onOpen: () => void }) {
  const text = readingChip(paper.reading_pass, paper.triage) ?? 'Not started'
  return (
    <Button variant="outline" size="sm" aria-label={`Reading: ${text}`} onClick={onOpen}>
      <BookOpenCheck aria-hidden />
      {text}
    </Button>
  )
}
