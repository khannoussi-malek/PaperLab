import { ArrowLeft, Menu } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { glass } from '@/components/glass'
import { ModeToggle } from '@/components/mode-toggle'
import { fadeIn } from '@/components/motion'
import { NavRail } from '@/layout/NavRail'
import { RailSlot } from '@/layout/PersistentRail'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

/** The shell's own `h1`. Exported so a view that draws its own (an editable title) matches the rest. */
export const shellTitle = 'min-w-0 truncate font-heading text-base leading-none font-semibold'

type Props = {
  /** A string becomes the toolbar's `h1`; a node is drawn as-is and must contain its own `h1` (see `shellTitle`). */
  title: ReactNode
  /** A drill-down's way back up, as a leading toolbar button: a chart to Charts, a dataset to where it came from. */
  back?: { href: string; label: string }
  /** This view's actions, at the right of the toolbar, before the theme toggle. */
  actions?: ReactNode
  /** This view's line in the status bar: counts, and what the view is showing. */
  status?: ReactNode
  /**
   * `true` when the view lays itself out to the pane's height (the graph, the workspace tabs) and scrolls its own
   * regions; `false` (the default) when the pane scrolls the view.
   */
  fills?: boolean
  /** This shell only stands in until the page's code arrives. The page brings its own toolbar, which would close a
   * theme menu opened here, so that button waits. Everything that leads to another view keeps working. */
  loading?: boolean
  children: ReactNode
}

/**
 * PaperLab's window: a toolbar across the top, the navigation rail down the left, the view in the middle and a status
 * bar along the bottom (see "Shell" in design-system/MASTER.md). It is the same chrome on every view, so only the
 * middle changes as you move around; nothing here scrolls but the rail and the view.
 *
 * The reader and first-run setup do not use it: both take the whole window on purpose.
 *
 * ponytail: each view renders its own `AppShell`, so React remounts the toolbar on every navigation. The desktop
 * sidebar is the exception: it lives once in `App` (PersistentRail) and moves into each shell's `RailSlot`, so its
 * glass pill glides across pages and its scroll survives. Lift the whole shell into `App`, with views publishing
 * title/actions/status through a context, if the toolbar ever needs the same.
 */
/** Whether the drawer is open in the stand-in shell, for the page's own shell that replaces it when the code arrives:
 * the two are different elements, so the page's shell would otherwise close a drawer the reader just opened. */
let standInDrawerOpen = false

export function AppShell({ title, back, actions, status, fills = false, loading = false, children }: Props) {
  const [navOpen, setNavOpenState] = useState(() => !loading && standInDrawerOpen)
  // Taken once: the next page's shell opens closed. A stand-in clears it as it goes too, so one left before its page
  // arrived (a back gesture) opens no drawer elsewhere; the page that replaces it has already read it by then.
  useEffect(() => {
    if (!loading) standInDrawerOpen = false
    return () => {
      if (loading) standInDrawerOpen = false
    }
  }, [loading])
  const setNavOpen = (open: boolean) => {
    if (loading) standInDrawerOpen = open
    setNavOpenState(open)
  }
  return (
    <div className="grid h-dvh grid-cols-1 md:grid-cols-[14rem_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
      <header data-glass-area="chrome" className={cn('col-span-full flex h-11 items-center gap-1 border-b border-glass-border px-2', glass)}>
        <Button variant="ghost" size="icon" aria-label="Open navigation" className="min-h-11 shrink-0 md:hidden" onClick={() => setNavOpen(true)}>
          <Menu aria-hidden />
        </Button>
        {back && (
          <Button variant="ghost" size="sm" asChild className="shrink-0 text-muted-foreground">
            <a href={back.href}>
              <ArrowLeft aria-hidden />
              {back.label}
            </a>
          </Button>
        )}
        <div className="flex min-w-0 flex-1 items-center px-1.5">
          {typeof title === 'string' ? (
            <h1 className={shellTitle} title={title}>
              {title}
            </h1>
          ) : (
            title
          )}
        </div>
        {actions}
        <div inert={loading}>
          <ModeToggle />
        </div>
      </header>

      {/* The one persistent sidebar (PersistentRail, mounted in App) moves in here, so navigating doesn't redraw it. */}
      <div className="hidden min-h-0 md:flex md:flex-col">
        <RailSlot />
      </div>
      <Dialog open={navOpen} onOpenChange={setNavOpen}>
        <DialogContent
          showCloseButton={false}
          className="top-0 left-0 h-dvh max-h-none w-64 max-w-[85vw] translate-x-0 translate-y-0 gap-0 rounded-none p-0 sm:max-w-[85vw] md:hidden"
        >
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          <DialogDescription className="sr-only">Go to a view or a workspace.</DialogDescription>
          <NavRail onNavigate={() => setNavOpen(false)} />
        </DialogContent>
      </Dialog>

      {/* Keyed by nothing: the view inside changes with the route, and fades in as it arrives. */}
      <main className={cn('min-w-0', fills ? 'flex min-h-0 flex-col overflow-hidden p-3' : 'overflow-auto p-3', fadeIn)}>
        {children}
      </main>

      {/* `.status-bar` is the stable hook for this view's counts, wherever the specs used to read them off a header. */}
      <footer className="status-bar col-span-full flex h-6 items-center gap-2 border-t border-glass-border px-3 text-xs text-muted-foreground">
        {status}
      </footer>
    </div>
  )
}
