import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { NavRail } from '@/layout/NavRail'

/**
 * The sidebar's one DOM home for the whole session. Every view draws its own `AppShell`, so a sidebar inside the shell
 * was destroyed and drawn again on every navigation: its glass pill restarted, its workspace list re-rendered and its
 * scroll reset. Instead `PersistentRail` renders the one `NavRail` into this node, and each shell's `RailSlot` moves
 * the node into place. Moving a node doesn't remount what React rendered into it.
 */
let host: HTMLDivElement | null = null
function railHost() {
  if (!host) {
    host = document.createElement('div')
    // `app-rail` (index.css) takes the sidebar out of the page cross-fade, so its pill glides live through it.
    host.className = 'app-rail flex min-h-0 flex-1 flex-col [&>nav]:flex-1'
  }
  return host
}

/**
 * The app's one desktop sidebar. Mount it once, after the routed page (App), so that on a navigation the new page's
 * slot has taken the node before the sidebar measures where its pill goes.
 */
export function PersistentRail() {
  return createPortal(<NavRail />, railHost())
}

// What the keyboard was on when the sidebar left the last page: the browser drops focus from a node that moves.
let focused: HTMLElement | null = null

// Moving isn't leaving: without this, an empty "New workspace" field takes the browser's blur for a cancel and closes.
const ignore = (event: Event) => event.stopPropagation()

/** Where a shell shows the sidebar: the persistent node moves in on mount and out on unmount, its focus with it. */
export function RailSlot() {
  const slot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const here = slot.current
    if (!here) return
    const node = railHost()
    here.appendChild(node)
    if (document.activeElement === document.body) focused?.focus({ preventScroll: true })
    return () => {
      const active = document.activeElement
      focused = active instanceof HTMLElement && node.contains(active) ? active : null
      queueMicrotask(() => (focused = null)) // the next page's slot mounts in this same commit, or there is none
      node.addEventListener('focusout', ignore, true)
      if (node.parentNode === here) here.removeChild(node)
      node.removeEventListener('focusout', ignore, true)
    }
  }, [])
  return <div ref={slot} className="flex min-h-0 flex-1 flex-col" />
}
