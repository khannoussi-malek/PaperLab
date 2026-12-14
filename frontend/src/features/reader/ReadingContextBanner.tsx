import { useReadingContext } from '@/services/queries'
import { workspaceHref } from '@/router/route'

/** A quiet line under the toolbar: what each workspace that searched this paper out says about it, its screening
 * priority and note (every such workspace, never just one). One that says neither takes no room: its name alone told
 * the reader nothing, and most papers carry only that. */
export function ReadingContextBanner({ paperId }: { paperId: string }) {
  const { data } = useReadingContext(paperId)
  const contexts = data?.contexts.filter((context) => context.priority != null || context.note) ?? []
  if (contexts.length === 0) return null

  return (
    <div className="reading-context-banner flex flex-wrap gap-x-1.5 border-b border-glass-border px-4 py-1.5 text-sm text-muted-foreground">
      <span>Why this paper is here: </span>
      <ul className="flex min-w-0 flex-col">
        {contexts.map((context) => (
          <li key={context.workspace_id}>
            <a href={workspaceHref(context.workspace_id, 'screening')} className="font-medium text-foreground hover:underline">
              {context.workspace_name}
            </a>
            {context.priority != null && <> · Priority {context.priority}</>}
            {context.note && <> · {context.note}</>}
          </li>
        ))}
      </ul>
    </div>
  )
}
