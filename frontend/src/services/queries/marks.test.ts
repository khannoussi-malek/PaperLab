import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import type { MarksOut, PaperMark } from '@/entities'
import { applyMarkPatch, noteRunSection } from './marks'

const mark = (over: Partial<PaperMark>): PaperMark => ({
  id: 'm1', category: 'claim', quote: 'The model reaches ninety percent accuracy on the benchmark.', page: 3,
  bbox: [[10, 10, 200, 20]], chunk_id: 'c1', section_chunk_id: 's1', state: 'suggested', recoloured: false, ...over,
})

describe('applyMarkPatch', () => {
  it('a recolour keeps the mark and marks it recoloured, as the server does, even to the same category', () => {
    const list: MarksOut = { marks: [mark({})], sections: [] }
    const [changed] = applyMarkPatch(list, 'm1', { category: 'claim' }).marks
    expect(changed).toMatchObject({ state: 'kept', recoloured: true, category: 'claim' })
  })
})

describe('noteRunSection', () => {
  it("drops a re-marked section's old suggestions from the list; kept marks and other sections stay", () => {
    const client = new QueryClient()
    const old = [mark({ id: 'a' }), mark({ id: 'b', state: 'kept' }), mark({ id: 'c', section_chunk_id: 's2' })]
    client.setQueryData<MarksOut>(['paper-marks', 'p1'], { marks: old, sections: [] })
    noteRunSection(client, 'p1', 's1', false)
    expect(client.getQueryData<MarksOut>(['paper-marks', 'p1'])!.marks.map((m) => m.id)).toEqual(['b', 'c'])
  })
})
