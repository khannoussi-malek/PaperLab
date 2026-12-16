import { useWorkspace } from '@/services/queries/workspaces'
import { parseRoute, readerBackHref, type Route } from '@/router/route'

const LABELS: { [N in Route['name']]: string } = {
  library: 'Library',
  workspace: 'Workspace',
  reader: 'Library', // never an origin: a jump between papers keeps the page before them
  manuscript: 'Manuscript',
  charts: 'Charts',
  chart: 'Chart',
  'chart-builder': 'Chart',
  dataset: 'Dataset',
  settings: 'Settings',
  'connect-claude': 'Connect Claude',
  setup: 'Setup',
  notes: 'Notes',
  references: 'References',
  graph: 'Graph',
}

/** The reader's back link to `href`, named after that page; a workspace by its name once it is known. */
export function backLink(href: string, workspaceName: string | undefined) {
  const route = parseRoute(href)
  return { href, label: (route.name === 'workspace' && workspaceName) || LABELS[route.name] }
}

/** The reader's back link: to the page it was opened from, else the Library. */
export function useReaderBack() {
  const href = readerBackHref()
  const route = parseRoute(href)
  const workspace = useWorkspace(route.name === 'workspace' ? route.workspaceId : '')
  return backLink(href, workspace.data?.name)
}
