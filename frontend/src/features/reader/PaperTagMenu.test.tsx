// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { DropdownMenu, DropdownMenuContent } from '@/components/ui/dropdown-menu'
import * as queries from '@/services/queries'
import { PaperTagMenu } from './PaperTagMenu'

afterEach(() => vi.restoreAllMocks())

const open = (data: unknown) => {
  vi.spyOn(queries, 'usePaperTagGroups').mockReturnValue({ data } as ReturnType<typeof queries.usePaperTagGroups>)
  render(<DropdownMenu open><DropdownMenuContent><PaperTagMenu paperId="p1" /></DropdownMenuContent></DropdownMenu>)
}

test('tags are counted, grouped by workspace, and each links to that workspace filtered by the tag', async () => {
  open([
    { workspace_id: 'w1', workspace_name: 'Alpha', tags: ['rct', 'a b,c'] },
    { workspace_id: 'w2', workspace_name: 'Beta', tags: ['rct'] },
  ])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Tags (3)' }))
  expect(await screen.findByText('Alpha')).toBeInTheDocument()
  expect(screen.getByText('Beta')).toBeInTheDocument()
  const href = (name: string) => screen.getByRole('menuitem', { name }).getAttribute('href')
  expect(href('Show papers tagged rct in Alpha')).toBe('#/workspaces/w1?tags=rct')
  expect(href('Show papers tagged a b,c in Alpha')).toBe('#/workspaces/w1?tags=a%2520b%252Cc')
  expect(href('Show papers tagged rct in Beta')).toBe('#/workspaces/w2?tags=rct')
})

test('a paper with no tags adds nothing to the menu', () => {
  open([])
  expect(screen.queryByRole('menuitem')).toBeNull()
})
