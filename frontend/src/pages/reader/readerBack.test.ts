import { describe, expect, it } from 'vitest'
import { backLink } from './readerBack'

const WS = '33333333-3333-4333-8333-333333333333'

describe('backLink', () => {
  it('names the page the reader came from, a workspace by its name', () => {
    expect(backLink('#/', undefined)).toEqual({ href: '#/', label: 'Library' })
    expect(backLink(`#/workspaces/${WS}?tab=screening`, 'Agents survey')).toEqual({
      href: `#/workspaces/${WS}?tab=screening`,
      label: 'Agents survey',
    })
    expect(backLink('#/notes', undefined).label).toBe('Notes')
    expect(backLink('#/graph', undefined).label).toBe('Graph')
    expect(backLink('#/settings/voice', undefined).label).toBe('Settings')
  })

  it("says Workspace until the workspace's name is known", () => {
    expect(backLink(`#/workspaces/${WS}`, undefined).label).toBe('Workspace')
  })
})
