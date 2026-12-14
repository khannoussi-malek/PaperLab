import { CircleHelp, CircleX, EllipsisVertical, Sparkles, ThumbsUp, Waves } from 'lucide-react'
import type { ReactNode } from 'react'
import { glass } from '@/components/glass'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { Hit, HitReviewUpdate } from '@/entities'
import { EXCLUDE_REASONS, canAccept, reasonLabel, sourceLabel, suggestionDetail } from '@/features/search/hitReview'

const menuSurface = cn(glass, 'w-56 bg-glass-strong ring-glass-border')

// The ⋮ dropdown and the right-click menu show the same items, built from their own Radix parts — same split as
// PaperMenu/PaperContextMenu. Actions only: the title/byline/abstract read happens in HitPreview's side panel
// (hover/focus), the same split PaperMenu/PaperPreview already use for papers.
const dropdownParts = {
  Item: DropdownMenuItem, Sub: DropdownMenuSub, SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent, Separator: DropdownMenuSeparator, Label: DropdownMenuLabel,
}
const contextParts = {
  Item: ContextMenuItem, Sub: ContextMenuSub, SubTrigger: ContextMenuSubTrigger,
  SubContent: ContextMenuSubContent, Separator: ContextMenuSeparator, Label: ContextMenuLabel,
}

type Props = {
  hit: Hit
  onReview: (hitId: string, body: HitReviewUpdate) => void
  // Seeds a one-hop citation-graph lookup from this hit directly — no import (free PDF) required first, since
  // Semantic Scholar only ever needs the hit's own doi/title (see workspace_search.snowball's docstring).
  onSnowball: (hitId: string) => void
  onAccept?: (hitId: string) => void
  acceptPending?: boolean
}

function MenuItems({ parts: M, hit, onReview, onSnowball, onAccept, acceptPending }: Props & { parts: typeof dropdownParts | typeof contextParts }) {
  const ai = suggestionDetail(hit)
  return (
    <>
      {/* The AI's full words live here too: below lg there is no side panel to say them. */}
      {ai && <M.Label className="text-xs font-normal text-muted-foreground">{ai}</M.Label>}
      {onAccept && canAccept(hit) && (
        <M.Item disabled={acceptPending} onSelect={() => onAccept(hit.id)}>
          <Sparkles aria-hidden />
          Accept AI suggestion
        </M.Item>
      )}
      {ai && <M.Separator />}
      <M.Item onSelect={() => onReview(hit.id, { stage1_status: 'relevant' })}>
        <ThumbsUp aria-hidden />
        Relevant
      </M.Item>
      <M.Item onSelect={() => onReview(hit.id, { stage1_status: 'maybe' })}>
        <CircleHelp aria-hidden />
        Maybe
      </M.Item>
      <M.Sub>
        <M.SubTrigger>
          <CircleX aria-hidden />
          Not relevant…
        </M.SubTrigger>
        <M.SubContent className={menuSurface}>
          {EXCLUDE_REASONS.map((reason) => (
            <M.Item key={reason} onSelect={() => onReview(hit.id, { stage1_status: 'not_relevant', stage1_exclude_reason: reason })}>
              {reasonLabel(reason)}
            </M.Item>
          ))}
        </M.SubContent>
      </M.Sub>
      <M.Separator />
      <M.Item onSelect={() => onSnowball(hit.id)}>
        <Waves aria-hidden />
        Find citing & cited papers
      </M.Item>
      {hit.sources.length > 0 && (
        <M.Label className="text-xs font-normal text-muted-foreground lg:hidden">Found via {hit.sources.map(sourceLabel).join(', ')}</M.Label>
      )}
    </>
  )
}

/** A hit row's ⋮ menu: stage-1 triage (relevant / maybe / not relevant, with a reason). */
export function HitMenu(props: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Result actions"
          title="Result actions"
          className="relative z-10 text-muted-foreground"
        >
          <EllipsisVertical aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={menuSurface}>
        <MenuItems parts={dropdownParts} {...props} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The same menu on right-click, opened where the pointer is. `children` is the row it wraps. */
export function HitContextMenu({ children, ...props }: Props & { children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className={menuSurface}>
        <MenuItems parts={contextParts} {...props} />
      </ContextMenuContent>
    </ContextMenu>
  )
}
