// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lens, Section } from '@/entities'
import { GUIDED_KEY } from '@/lib/guidedGate'
import { LensPanel } from './LensPanel'
import type { LensReader } from './useLensReader'

let read: string[] = []
vi.mock('@/services/queries/quiz', () => ({ useSectionReads: () => ({ data: read }) }))
vi.mock('@/services/queries/lenses', () => ({
  useSetSectionRole: () => ({ error: null, isPending: false, mutate: vi.fn() }),
  usePaperBriefs: () => ({ data: [], isPending: false, error: null, refetch: vi.fn() }),
  useInvalidateBriefs: () => vi.fn(),
}))

const lens = { id: 'key_ideas', label: 'Key ideas', chunk_ids: ['c1'], positional_fallback: false, missing_roles: [] } as unknown as Lens
const sections = [{ title: 'Method', role: 'method', source: 'user', chunk_ids: ['c1'], first_chunk_id: 's1', page: 2, preview: '' }] as unknown as Section[]
const reader = { lens, sections, sectionsQuery: { error: null }, headed: true } as unknown as LensReader

function renderLens() {
  const client = new QueryClient()
  render(<QueryClientProvider client={client}><LensPanel paperId="p1" reader={reader} hasPdf /></QueryClientProvider>)
}

beforeEach(() => {
  read = []
  localStorage.clear()
})

describe('LensPanel with Guided reading on', () => {
  it('folds the brief behind the unticked sections, and Show anyway opens it', () => {
    localStorage.setItem(GUIDED_KEY, 'on')
    renderLens()
    expect(document.body.textContent).toContain("This brief covers sections you haven't ticked yet (1 left). Read them first, or Show anyway.")
    expect(screen.queryByRole('button', { name: 'Generate brief' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show anyway' }))
    expect(screen.getByRole('button', { name: 'Generate brief' })).toBeInTheDocument()
  })

  it('shows the brief once the covered section is ticked', () => {
    localStorage.setItem(GUIDED_KEY, 'on')
    read = ['s1']
    renderLens()
    expect(screen.queryByText(/haven't ticked yet/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Generate brief' })).toBeInTheDocument()
  })

  it('shows the brief straight away while the switch is off', () => {
    renderLens()
    expect(screen.getByRole('button', { name: 'Generate brief' })).toBeInTheDocument()
  })
})
