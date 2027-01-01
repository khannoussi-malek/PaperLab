import { useState } from 'react'
import { HistoryList } from '@/components/history/HistoryList'
import { MoreFold } from '@/components/MoreFold'
import { useHitHistory } from '@/services/queries'

/** A result's History: a closed fold at the end of its preview. It loads the first time the fold opens. */
export function HitHistory({ workspaceId, hitId }: { workspaceId: string; hitId: string }) {
  const [open, setOpen] = useState(false)
  const history = useHitHistory(workspaceId, hitId, open)
  return (
    <MoreFold label="History" onOpen={() => setOpen(true)}>
      <HistoryList
        items={history.data ?? []}
        loading={open && history.isPending}
        error={history.isError}
        onRetry={() => void history.refetch()}
      />
    </MoreFold>
  )
}
