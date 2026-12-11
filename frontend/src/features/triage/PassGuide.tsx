import { BookMarked } from 'lucide-react'
import type { Pass } from '@/entities/passes'
import { Button } from '@/components/ui/button'

/** How to do one pass: its steps and when it is done (the reading method's own guide, moved out of the toolbar). */
export function PassGuide({ pass, onOpenReferences }: { pass: Pass; onOpenReferences: () => void }) {
  return (
    <section aria-label={`How to do pass ${pass.pass}`}>
      <h3 className="text-sm font-medium tabular-nums">{pass.heading}</h3>
      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm">
        {pass.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ul>
      <p className="mt-1.5 text-sm">
        <span className="font-medium">Done when</span>
        {pass.doneWhen.slice('Done when'.length)}
      </p>
      {pass.fiveCs && (
        <>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm">
            {pass.fiveCs.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="mt-1.5 text-sm">{pass.then}</p>
        </>
      )}
      {pass.references && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={onOpenReferences}>
          <BookMarked aria-hidden />
          Open References
        </Button>
      )}
    </section>
  )
}
