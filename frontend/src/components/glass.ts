/**
 * Frosted surface for app chrome (see "Glass" in design-system/MASTER.md), with liquid glass's lit top edge (an inset
 * highlight, which composes with any `shadow-*` the surface adds). Pair with a `*-glass-border` hairline.
 */
export const glass = 'bg-glass backdrop-blur-lg backdrop-saturate-150 inset-shadow-[0_1px_0_var(--glass-rim)]'

/**
 * The chosen side of a segmented choice (a toggle with `aria-pressed`): a primary tint and ring, so it stands out on
 * glass in both themes (liquid glass leaves a pressed toggle's own fill alone). Pair with a Check where the choice is
 * a decision, so it never rests on colour.
 */
export const chosen = 'aria-pressed:bg-primary/15 aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-primary/50 aria-pressed:font-medium aria-pressed:text-foreground'
