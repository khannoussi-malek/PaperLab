import type { Section } from '@/entities'

export type Placed = Pick<Section, 'role' | 'title' | 'page'>

/** How far into the PDF the title and author lines can reach; a heading after that is a section, whatever its role. */
const FRONT_PAGES = 2

/**
 * The sections to read, tick and be quizzed on, in reading order: no back matter, and no title or author lines, which the
 * PDF's headings list as sections before the abstract. Numbered headings are always sections. The untitled opening
 * stays when no heading says "abstract", because the abstract is then in it.
 */
export function readingSections<T extends Placed>(sections: T[]): T[] {
  const start = sections.findIndex(({ role }) => role === 'abstract' || role === 'intro')
  const isFront = ({ role, title, page }: T, index: number) =>
    index < start && role === 'other' && page <= FRONT_PAGES && (title === null ? sections[start].role === 'abstract' : !/^\s*\d/.test(title))
  return sections.filter((section, index) => section.role !== 'back' && !isFront(section, index))
}
