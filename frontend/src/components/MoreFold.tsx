import type { ReactNode } from 'react'

/** A closed fold for what a panel offers beyond its main action; the label names what is inside. Native <details>: keyboard and screen readers for free. */
export function MoreFold({ label, onOpen, children }: { label: string; onOpen?: () => void; children: ReactNode }) {
  return (
    <details className="more-fold group rounded-lg border border-glass-border" onToggle={(e) => e.currentTarget.open && onOpen?.()}>
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium select-none">{label}</summary>
      <div className="flex flex-col gap-3 px-3 pt-1 pb-3">{children}</div>
    </details>
  )
}
