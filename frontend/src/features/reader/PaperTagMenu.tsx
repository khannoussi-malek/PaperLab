import { Tags } from 'lucide-react'
import { glass } from '@/components/glass'
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { usePaperTagGroups } from '@/services/queries'
import { workspaceHref } from '@/router/route'

/** The paper's tags in the reader's Tools menu, by workspace; each opens that workspace's papers filtered by the tag. */
export function PaperTagMenu({ paperId }: { paperId: string }) {
  const groups = usePaperTagGroups(paperId).data ?? []
  const count = groups.reduce((sum, group) => sum + group.tags.length, 0)
  if (count === 0) return null
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Tags aria-hidden />
        Tags ({count})
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className={cn(glass, 'max-h-80 max-w-64 overflow-y-auto bg-glass-strong ring-glass-border')}>
        {groups.map((group) => (
          <div key={group.workspace_id} role="group" aria-label={group.workspace_name}>
            <DropdownMenuLabel className="truncate text-xs text-muted-foreground">{group.workspace_name}</DropdownMenuLabel>
            {group.tags.map((name) => (
              <DropdownMenuItem key={name} asChild>
                <a
                  href={workspaceHref(group.workspace_id, 'papers', undefined, { tags: [name], match: 'any' })}
                  aria-label={`Show papers tagged ${name} in ${group.workspace_name}`}
                >
                  <span className="truncate">{name}</span>
                </a>
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
