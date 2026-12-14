# PaperLab design system

The single source of truth for how PaperLab looks. Read this before any task that changes what the
UI looks like or how it behaves. If a value here and a value in `src/index.css` disagree, fix
`index.css`.

## Direction

A calm reading tool, in the spirit of Readwise Reader or Zotero 7. The PDF is the content; the
interface around it stays quiet. Desktop first. Light and dark themes, chosen with the toggle
(Light / Dark / System).

Derived from ui-ux-pro-max (`~/.claude/skills/ui-ux-pro-max`), then curated. The generator is tuned
for landing pages, so only these parts of its output were kept:
- Palette: "document grey + scan blue", from
  `search.py "document reader annotation tool minimalism swiss neutral" --design-system`.
- Type pairing: Crimson Pro + Atkinson Hyperlegible ("academic, research, scholarly, accessible"), from
  `search.py "research paper reader note-taking productivity tool calm minimal content-first academic" --design-system`.
- Rejected from its output: landing-page patterns, the mobile touch-first flat style, the OLED-dark-only
  style, and loading fonts from Google (this app is local-first, so fonts are bundled with `@fontsource`).
- Glass (added 2026-09-13, "subtle"): ui-ux-pro-max's Glassmorphism style (`search.py "glassmorphism" --domain style`),
  toned down for reading: more opaque surfaces than its 15–30% default, so text keeps ≥ 4.5:1.

## Shell

PaperLab is a desktop app, not a web page: it fills the window, and nothing about the window scrolls. The pattern is
ui-ux-pro-max's first rule for desktop software (`search.py "enterprise desktop application dense toolbar sidebar
status bar" --stack javafx`, severity High): *"application shell plus feature workspaces — a stable navigation around
changing work areas. Don't replace the whole shell for every feature."*

`AppShell` (`@/components/AppShell`) is that shell, a `h-dvh` grid of four fixed parts:

| Part | Size | Holds |
|---|---|---|
| Toolbar | `h-11`, glass, hairline under | An optional back button, the view's `h1` (`shellTitle`: `font-heading text-base`), the view's actions, `ModeToggle` |
| Rail (`NavRail`) | `14rem`, glass, hairline right | Library / Graph / Charts / Notes / References, then the workspaces, then Connect Claude / Settings pinned to the bottom |
| View | the rest | The route's page, and the only part that changes |
| Status bar | `.status-bar`, `h-6`, `text-xs text-muted-foreground` | This view's counts: "24 papers", "1 paper · 0 notes", "24 papers, 57 links" |

- **A view never draws its own chrome.** No page title bigger than `text-base`, no per-page theme toggle, no per-page
  navigation buttons, no `mx-auto max-w-*` centring the whole page. A page that did any of these read as a web page.
- **Actions go in the toolbar**, quiet (`variant="ghost" size="sm"`) except the one primary action per view, which
  stays `default` ("Add papers", "New chart").
- **A drill-down gets `back`**, not a link in its body: a chart backs out to Charts, a dataset to where it came from.
  The rail stays lit on the section it belongs to (`activeNav` in `@/components/nav`).
- **Content is capped, not centred**: a view wraps its content in a `max-w-*` that suits it, left-aligned inside the
  pane, so nothing stretches across a wide monitor and nothing floats in the middle of the window. `max-w-3xl` for a
  view that is mostly prose and forms (Settings; ui-ux-pro-max, Layout → Container Width: 65–75 characters),
  `max-w-5xl` for one with code or data to read across (a chart, a dataset, Connect Claude). A view with a preview
  column beside its list fills the pane instead (the library, Charts): the cap would only squeeze the list.
- **`fills`** is for a view that lays itself out to the pane's height and scrolls its own regions (the graph, the
  workspace tabs). Without it the pane scrolls the view.
- **Two views take the whole window and draw no shell**: the reader (the paper needs the width) and first-run setup
  (there is nothing to navigate to yet). The reader's toolbar is the same `h-11` glass bar with the same quiet
  buttons, so the chrome still reads as one app.

- **The sidebar's current item: a gliding glass pill** (owner, 2026-11-07). `NavRail` draws one glass pill on the
  `aria-current` link, top views and workspaces alike. Those rows paint no fill of their own (`railItem(active, true)`),
  keeping only the heavier weight. Settings' own section list keeps the plain `railItem` look.
  - **One sidebar for the whole app** (owner: "the nav bar re-renders, so the animation glitches and feels like it
    restarts"). Every view draws its own `AppShell`, which used to destroy and redraw the sidebar on each navigation.
    Now `App` renders one `PersistentRail` into a node that lives all session, and each shell's `RailSlot` moves that
    node into place. Moving a node doesn't remount the React component, so the sidebar, its pill and its scroll survive
    navigation. It is mounted after the routed page, so the new slot holds the node before the pill measures. The
    mobile drawer still draws its own sidebar.
  - **The glide is a Web Animation, transform only, 650 ms with the tabs' spring.** On a navigation the pill goes
    to its new item at once and animates from where it is drawn that instant, a running glide included, so a second
    click mid-glide carries on instead of snapping.
  - **Navigation is a view transition** (`withViewTransition`):
    - It holds a still picture of the old page until the new one has rendered, which takes about 600 ms on Charts
      and Notes. The glide is therefore created paused and played on the transition's `ready`
      (`currentViewTransition`); otherwise it ran behind the still and showed up nearly finished.
    - The sidebar has its own transition name (`.app-rail`, old picture hidden, new one not faded). Otherwise the
      cross-fade showed two pills, a frozen one on the old item and the gliding one.
  - Checked by recording the navigation as video and reading it frame by frame. Screenshots taken by a script wait
    for the busy page, so they show only the end state.
  - The pill follows the workspace list's scroll, fades out while its row is scrolled out of view, and jumps under
    reduced motion.
- **Smoothness of the gliding pieces:** the sidebar pill, the tab pill and the menu highlight are each their own
  compositor layer (`will-change: transform`), and their movement is a transform. The tab pill's width change still
  runs on the main thread; that is the one part a busy page can stutter.

## Glass

The app chrome is frosted glass over a faint blue/violet glow on the page background. The paper is not.
- **Glass (`glass` from `@/components/glass`: `bg-glass backdrop-blur-lg backdrop-saturate-150`)**, with a
  `border-glass-border` or `ring-glass-border` hairline: reader toolbar, the reader's right panel (Notes | Chat), library
  list card, the workspace sidebar, the workspace Chat tab, alerts.
- **Strong glass (`bg-glass-strong`)** where content sits behind: note cards, the composer and chat questions (no blur
  of their own; blur inside blur looks muddy), the theme menu, row menus, the hover card and dialogs (these also blur).
- **Never glass:** the PDF page, highlights, the citation flash, and the AI provenance surface
  (`bg-provenance-llm-surface` wins, including under chat answers).
- OS "Reduce transparency" swaps both glass tokens for `card`, so every surface turns solid.
- Native controls and scrollbars follow the app's theme, not the OS's: `html:root` sets `color-scheme` in `index.css`,
  with enough weight to beat PDF.js's stylesheet, which sets its own.
- Measured contrast on glass (screenshots, both themes): body text 10.8–17.7:1, muted text 5.8–7.5:1.
- **Liquid glass (added 2026-11-07, owner: "as close as possible to Apple glass, as realistic as possible"):** the
  look of Apple's Liquid Glass, kept quiet where people read.
  - **Lit edge on every glass surface:** `glass` carries an inset 1 px top highlight (`--glass-rim`, white 70% light /
    9% dark), the light catching the top edge. It composes with any `shadow-*` on the same surface.
  - **Buttons are glass** (`components/ui/button.tsx`, asked for 2026-11-07):
    - primary is tinted glass: solid `primary` (for contrast), a 15% white sheen that fades out above the label, a lit
      top edge (`--button-rim`) and a soft primary glow;
    - outline is clear glass (`bg-glass`) and secondary is strong glass, both with a `glass-border` hairline and the
      lit edge; disabled, they drop the glass (no fill, no lit edge, no lens) and keep the half opacity, so a button
      that can't run never looks like one that can;
    - ghost stays bare and turns to strong glass on hover; destructive keeps its tint and gets the lit edge;
    - a press scales the button to 97% instead of nudging it 1 px, and only when motion is allowed;
    - no `backdrop-filter` on buttons: there are hundreds per page, and they sit on flat panels where a blur shows
      nothing.
  - **Menus, context menus, their submenus and selects: a gliding glass highlight** (owner, 2026-11-07, after the
    workspace tabs). `MenuGlide` (`components/ui/menu-glide.tsx`) sits first inside each menu surface (inside the
    viewport, for a select) and follows whichever item Radix marks `data-highlighted`, by pointer or keyboard.
    - It is `bg-accent` with a glass hairline, the lit top edge and a small shadow. Items paint no highlight of their
      own; destructive items keep their red tint, and an open submenu's trigger keeps its fill.
    - It glides in 220 ms with a slight spring, quicker than the tabs' 650 ms because menus are walked item by item
      and a slow highlight trails the pointer. It fades out when nothing is highlighted, and comes back in place
      rather than sliding from where it was. Under reduced motion it jumps.
    - No lens of its own: the menu surface is already a lens and a backdrop root, so a lens inside would only see the
      menu.
  - **Light bending, tunable in Settings → Glass** (owner, 2026-11-07: glass on floating surfaces, toolbar and rail,
    buttons and reader panels, with live settings). `components/liquid-glass/` holds it:
    - `LiquidGlassProvider` (in `main.tsx`) finds every glass surface of a switched-on area. Each one gets `data-lg`
      and a lens of its own size and corner radius (`--lg-lens`); same-size surfaces share one SVG filter.
    - `index.css` ("Liquid glass") frosts and saturates the backdrop, then bends it through the lens, in
      liquid-glass-react's order. It also turns the surface's fill see-through (`--lg-opacity`), or paint would hide
      the bending.
    - The lens (`lens.ts`) pulls the page in from the edge, red, green and blue by different amounts. It is built
      from the surface's real outline, because a map stretched to another shape bends the wrong places. It never
      bends outwards, which samples past the surface where the backdrop is empty.
    - The lens starts from a solid `--card` base. On a glass panel the backdrop is empty, and blending the three colours
      over nothing turned white buttons grey, so they looked disabled.
    - In the dark theme `--lg-tone` caps how bright the backdrop gets (white comes down to a quarter), so menus keep
      4.5:1 over a white PDF page. `e2e/glass-contrast.spec.ts` measures both from screenshots.
    - **Areas:**
      - floating: Radix menus, popovers, selects and dialogs by `data-slot`, plus `.citation-card` and
        the reader's floating cards;
      - chrome: `data-glass-area="chrome"` on the shell toolbar and `NavRail`;
      - buttons: outline and secondary only (primary is solid);
      - reader: `data-glass-area="reader"` on the reader toolbar and right panel.
      A new glass surface joins an area by one of these markers.
    - **Settings** (`settings.ts`, saved per browser under `paperlab-glass`):
      - Displacement scale, Blur amount, Saturation and Chromatic aberration are liquid-glass-react's own, with its
        formulas (blur = 4 + 32 × amount px; green and blue bend 5% and 10% more per aberration step). Values from
        its demo, liquid-glass.maxrovensky.com, carry over 1:1; Settings links it. Edge width and Opacity are
        PaperLab's.
      - Defaults are the owner's own look, tuned in the preview (2026-11-07, second pass, replacing 151 / 0.55 /
        105 / 1.3 / 8 / 15%): Displacement scale 80, Blur amount 0.0375 (5.2 px), Saturation 105%, Chromatic
        aberration 0 (no colour split), Edge width 14 px, Opacity 35%. Light frost with more tint: the tint, not
        the blur, keeps text readable. The library's own defaults were 70, 0.0625, 140 and 2.
      - The demo's Corner radius (each component keeps its own), Elasticity (a mouse-following stretch) and Over
        light (a dark tint, which would put dark text on dark glass in light theme) are left out.
    - **Live preview** (owner, 2026-11-07: "a demo in the settings so the user can see and test", then "on the right
      side"). `GlassPreview` sits right of the sliders from `lg` (a 30rem column) and above them below that, pinned
      (`sticky`) either way while you scroll them. Glass is the one Settings section wider than the reading width
      (`max-w-6xl`), to make room for it. Its stage
      (`.glass-stage`) is busy on purpose (colour blobs, stripes, a title and a paragraph), because glass over a plain
      background shows nothing. On it:
      - a glass card to drag, or move with the arrow keys (Shift for bigger steps); it is lensed whatever the areas
        say (`data-glass-demo`);
      - the workspace tab bar's gliding lens pill (`TabPill`/`useTabPill`, shared with `WorkspaceTabBar`);
      - a menu surface with the gliding highlight, decorative and hidden from screen readers;
      - the primary, outline and secondary buttons.
      The pieces sit on the stage, never inside the card: glass inside glass sees only the outer glass.
    - **Chromium only** (`bendsLight`): Safari and Firefox keep plain frost, and Settings says so. Reduce
      transparency turns every lensed surface solid.
    - **Limit:** glass only shows what is behind it. The toolbar, rail and reader panels sit beside the content, not
      over it, so there they bend only the background glow and barely show. Making them show needs the content to
      scroll under them, a layout change not made yet.
    - `liquid-glass-react` itself isn't installed: its component forces white 20 px system text and centres itself on
      a point. Toasts stay Sileo's own (see "Notifications").
## Stack

- Components: shadcn/ui, style `radix-nova`, in `src/components/ui/`. Add one with
  `npx shadcn@4.21.0 add <name>` or through the shadcn MCP server (`.mcp.json` at the repo root).
  Never hand-copy a component.
- Styling: Tailwind CSS 4 utility classes. No per-feature `.css` files. The only stylesheets are
  `src/index.css` (tokens) and PDF.js's own `pdf_viewer.css`.
- Icons: `lucide-react` only. Decorative icons get `aria-hidden`; icon-only buttons get `aria-label`.
- Class merging: `cn` from `@/lib/utils`.

## Tokens

Defined in `src/index.css` as CSS variables and exposed to Tailwind through `@theme inline`
(so `bg-primary`, `text-muted-foreground`, `bg-provenance-llm-surface`, …).

| Token | Light | Dark | Use |
|---|---|---|---|
| `background` | `#f8fafc` | `#0f172a` | App background |
| `foreground` | `#0f172a` | `#f1f5f9` | Body text |
| `card` | `#ffffff` | `#1e293b` | Cards, toolbar |
| `primary` / `primary-foreground` | `#2563eb` / `#ffffff` | `#60a5fa` / `#0f172a` | The one primary action per view, focus ring |
| `muted` / `muted-foreground` | `#f1f5f9` / `#475569` | `#1e293b` / `#94a3b8` | Reader pane background, secondary text, quotes |
| `destructive` | `#dc2626` | `#f87171` | Errors, delete |
| `included` | `#15803d` | `#4ade80` | Status "included" (green) on snowball tree boxes and legend; excluded is `destructive`, not screened is `muted` |
| `border` / `input` | `#e2e8f0` / `#cbd5e1` | white 10% / white 15% | Dividers, field borders |
| `provenance-llm` / `-foreground` | `#6d28d9` / `#ffffff` | `#a78bfa` / `#1e1b4b` | AI provenance badge |
| `provenance-llm-surface` | `#f5f3ff` | `#221d3a` | AI note card and chat answer background (dark: slate with a violet tint, softened 2026-09-14) |
| `highlight-draft` | blue 25% | same | The pending selection. Saved highlights use their note's colour (see "Highlight colours") |
| `glass` / `glass-strong` | white 70% / white 85% | slate-800 55% / slate-800 92% | Frosted chrome / cards and floating surfaces |
| `glass-border` | slate-400 35% | white 10% | Hairline on glass |
| `paper` | #fbf8f0 | #fbf8f0 | Card surface for paper-like cards (triage card); light in both themes inside a `.paper-surface` scope that re-declares the light tokens. Measured AA: foreground #0f172a on paper 16.8:1, muted-foreground #475569 on paper 7.1:1 |
| `ambient-1` / `ambient-2` (body glow) | blue 12% / violet 10% | blue 18% / violet 16% | Radial glows behind the glass |
| `on-page-ring` | `#2563eb` | same | Focus ring for controls on the always-white PDF page (citation buttons); fixed across themes so dark theme still keeps 3:1 |

All text pairs above meet WCAG AA (4.5:1) in their theme. Check any new pair before using it.

Fonts: body `Atkinson Hyperlegible Next Variable` (`font-sans`), headings `Crimson Pro Variable`
(`font-heading`). Radius `0.625rem`.

## Highlight colours

- Each note has one colour, lowercase `#rrggbb`. Presets: Yellow `#facc15` (default), Green `#4ade80`,
  Blue `#60a5fa`, Pink `#f472b6`, Orange `#fb923c`, plus any custom colour. No violet preset: violet means AI.
- A highlight draws its colour at 40% with `mix-blend-multiply`. An AI note's highlight ("AI" or "AI · edited") draws at
  15%, so the reader's own highlights stand out (`highlightFill(hex, provenance)`). The active note gets a `primary` outline,
  never a colour swap.
- Pick colours with `HighlightColorPicker` only (composer, panel card, hover card). Swatches are named buttons
  with `aria-pressed`; a custom colour commits when the native picker closes.
- New highlights start on the last colour used (`localStorage` `paperlab-highlight-color`, yellow if unavailable).

## PaperLab-specific rules

- **Provenance is never subtle.** Every note shows a `ProvenanceBadge` with an icon and a label
  ("You", "AI", "AI · edited"). AI notes also get the `provenance-llm-surface` background. Never
  rely on colour alone.
- **The PDF page stays white in both themes.** It is the paper. Highlights use `mix-blend-multiply`.
- **Nothing that shifts selection coordinates** goes on `.pdf-page`: no border, no padding.
- **Stable test hooks.** Keep the class names and accessible names the Playwright specs use
  (`.status-bar`, `.paper-row`, `.status`, `.paper-preview`, `.chart-preview`, `.search-count`, `.no-matches`, "Clear search", `.pdf-page`, `.pdf-overlay`, `.highlight`, `.draft`, `.zoom-level`,
  `article.note`, `.provenance-badge`, `.note-hover-card`, `.reader-panel`, `article.chat-answer`, `.chat-question`,
  `.chat-sources`, `.chat-answer-text`, `.chat-cite`, `.chat-answer-footer`, `.chat-following`,
  `article.chat-answer[data-parent-id]`, `.chunk-flash`, `.save-as-note`,
  `.retraction-banner`, `.reader`, `.highlight.active`, `a.workspace-note`, `section[data-paper-id]`, `.chat-scope`,
  `[data-paper-id]` on "Add papers" options, the "Note" / "Save note" / "Zoom in" / "Toggle theme" / "Question" / "Ask" /
  "Save as note" / "Retry" / "Re-index" / "Follow up" / "Stop following" / "Resize panel" / "Resize preview" / "Edit details" / "Save" / "Cancel" names, the "Ask this paper"
  and "Ask this workspace" headings and "Suggested questions" list, the "Edit details" dialog with its "Title" /
  "Authors" / "Year" / "Venue" /
  "DOI" fields and "Retracted" checkbox, the "Workspaces" navigation with "New workspace" / "Workspace name" /
  "Workspace actions" / "Rename" / "Delete", the "Paper actions" / "Add to workspace…" / "Remove from workspace" /
  "Add papers" / "Search papers" names, the "Notes" / "Chat" and "Papers" / "Notes" / "Chat" tabs, and the colour names
  "Yellow" … "Orange" / "Custom colour"). Also `article.dataset-card`, `.capture-box`, `.capture-crop`,
  `.table-region`, `.table-marker`, `.number-mark`, `.chart-view`, `.chart-warning`, `.chart-row`, `a.own-dataset`,
  `.series-card`, `.note-chart`, the "Data" tab, and the names "Capture table" / "Table name" / "Save table" /
  "Column N name" / "Column N actions" / "Row N actions" / "Row R, column C" / "Add as number" / "Label" / "Number
  found" / "Value" / "± error" / "Unit" / "Add number" / "Charts" / "New dataset" / "New chart" / "Chart actions" /
  "Chart title" / "Dataset name" / "Pasted data" / "CSV file" / "Create dataset" / "Charts use this data" / "Save
  anyway" / "View data table" / "Chart data" / "Add series" / "Choose data" / "Save chart" / "Save changes" / "Save
  as copy" / "Attach chart" / "Search charts" / "Remove chart" / "Add to note…" / "Quick chart" / "Open" /
  "Open chart". Also
  `article.connection-card`, `.cloud-tag`, `.key-hint`, `.test-result`, `li.model-row`, `.embedding-indexed`,
  `.search-model-status`, `.search-notice`, `.search-source-status`, `.search-rebuild`, and
  the names "Settings" / "Add connection" / "Test" / "Edit connection" / "Delete connection" / "Add model" / "Add a
  model" / "Search or type a model name" / "Default model" / "Remove <name> from chat" / "Delete <name> from disk" /
  "Model to pull" / "Pull" / "Pulling <name>" / "Kind" / "Preset" / "Name" / "Base URL" / "API key" / "Replace key" /
  "Remove key" / "Save connection" / "Model" / "Manage models…" / "Set up a model" / "Open settings" / "Embedding
  model" / "Re-index library" / "Re-index the library?" / "Re-index" / the region "Search" / "Download search model ·
  <N> MB" / "Downloading the search model" / "Search source" / "Connection" / "Model" / "Switch search to <label>" /
  "Switch search to <label>?" / "Switch" / "Rebuilding search" / "Try again" / "Pull nomic-embed-text · 274 MB" /
  "Use another search source". Also `.reference-row`, `.references-summary`
  and `.reference-list`. Also `.reading-chip`, `li.paper-row[data-paper-id]`, and the names
  "Reading: …" (the reader toolbar's chip), "Reading" (the library menu's submenu and the list's filter), "Passes
  finished", "Decision", "None yet", "Pass 1"–"Pass 3", "Keep", "Later", "Drop", "Not decided", "Open References".
  Since the simplify passes (#298, #299): the reader's "Notes" / "Chat" / "Read" / "Related" tabs, the "More" menu
  (Data, Evidence), the "Passes" and "Review steps" / "Step 1 view" tablists, the "Workspace" tablist
  (Papers / Notes / Chat / Evidence / Write / "Systematic review"), the "Add papers" menu button, "Sort papers",
  "Check an idea" and "Delete from library…".
  Also the names "Connect Claude" / "Open Connect Claude" / "Your system" (tabs "macOS" / "Windows" / "Windows + WSL" /
  "Linux") / "PaperLab folder" / "Copy" / "Copied" / "Check the server", and the regions "Claude Desktop" / "Claude
  Code" / "Check PaperLab's side".
  Also `.suggested-note` (with `data-note-index`), `[data-chrome]`, `.note-paper`, `.unlink-warning`, `.moved-notice`
  and `.notes-empty`, and the names "Suggested note" / "Save" / "Saved · Open" / "Open" / "Papers" (the card action
  and the dialog) / "Search papers" / "Paper" (the Notes page filter) / "Notes" (the library link, and the link in
  "Moved to Notes").
  Style with utility classes next to them.
- **Notes filter.** The top of the Notes tab has two filter chips in a `role="group"` "Show notes from": `aria-pressed`
  rounded-full buttons "You" and "AI", each with a count (`tabular-nums`). On: filled in the provenance badge's colours
  (You `bg-secondary ring-input`, AI `bg-provenance-llm-surface text-provenance-llm`) with a `Check` icon. Off: their own
  `UserRound` / `Sparkles` icon, no fill, `text-muted-foreground` and a `ring-border` outline. So state never rests on
  colour alone. Both start on; "AI" covers edited AI notes. They filter the list only, never the highlights on the paper.
  With every note filtered out, the list says "No notes match these filters."
- **Quotes stay short.** A note's quoted passage (panel card, composer, hover card) shows at most two lines, cut with
  an ellipsis (`line-clamp-2`), with the full passage in `title`. The note's own body is never clamped in the panel.
- One primary button per view. Destructive actions use `text-destructive` and ask for confirmation.
  A delete icon repeated on every list row stays `text-muted-foreground` until its row is hovered or focused.
- **A note card copies its own quote.** Every `NoteCard` with an anchor on the open paper starts its footer with a
  ghost `icon-sm` `Copy` button labelled "Copy quote", in both variants. It copies the anchor's `quoted_text` alone,
  swaps to `Check` for 1.5 s, announces "Quote copied." in an `sr-only` `role="status"`, and shows a refused
  clipboard as a `role="alert"` line in the same footer.
- **The hover card manages its note.** It is `NoteCard` in its compact variant (`div.hover-note`, never an
  `article.note`): Copy quote, colour, Edit, Delete. It stays open while the pointer is on the highlight or the card, closes
  300 ms after it leaves both, and never closes while any of its notes is being edited. Keyboard users use the panel.
- **A fresh selection floats a copy button.** While a pending selection exists, a primary `icon-sm` `Copy` button
  labelled "Copy text" floats just under the last line of the selection, inside the page overlay (which is
  click-through, so the button sets `pointer-events-auto`). `mousedown` is prevented so pressing it keeps the
  selection. It copies the passage without saving anything, shows `Check` for 1.5 s, and a refused clipboard goes to
  the reader's error alert. Right-click keeps its own Copy text entry.
- **Right-click is resolved by the highlight hit-test.** A saved highlight opens the note menu (colours, Edit note,
  Copy quote, Delete note); the pending selection opens the draft menu (Highlight in <colour>, Add note…, Copy text,
  Cancel); anywhere else the browser keeps its own menu. The menu is the shadcn `DropdownMenu` anchored at the
  pointer, and a failed copy shows in the error alert.

## Chat

Pattern from ui-ux-pro-max (`search.py "AI chat panel streaming answer citations sidebar" --domain ux`): stream text as
it arrives instead of a long spinner, and label AI output clearly (severity High). shadcn guidance
(`--stack shadcn "tabs tooltip"`): Tabs for switching related panels, Tooltip rather than `title` for hints.
- **Where:** the second tab of the reader's right panel (`RightPanel`, shadcn `Tabs`). The tab
  is in the hash (`#/papers/:id?tab=chat`). Both panels stay mounted, so switching never loses a streaming answer.
  Selecting text in the PDF switches to Notes, where the composer is.
- **One Q&A** (Q&As `gap-6` apart): the question is a `text-sm` `bg-glass-strong` bubble on the right, at most 85% wide,
  `rounded-2xl rounded-br-sm`. The answer is a soft card: `rounded-2xl bg-provenance-llm-surface p-3.5`, no border, and
  nothing that repeats under every answer (the owner found a per-answer footer line and a side border repetitive,
  2026-09-14). Inside: the streamed text (`text-sm leading-relaxed`), then one quiet row with the `Sparkles` AI mark in
  `text-provenance-llm` and a small outline pill per source (`C1`, `C2`, …) that wrap among themselves.
- **Details wait behind hover and focus** (shadcn `Tooltip`, one provider per answer): the AI mark (focusable, class
  `chat-answer-footer`, its sr-only text is the label) shows `AI · <model> · prompt v<N>`. A pill and an inline `[C1]`
  show the source in words, `Source 1: page 6, section “2.4 Analysis”` (`describeSource` in `citations.ts`), over
  "The AI used this passage. Click to see it in the paper." "C1" alone means nothing to a reader, so the same words
  are each button's accessible name. A whole-paper answer shows one `Whole paper · N chunks` badge instead of pills.
- **Waiting:** until the first token, three `bg-provenance-llm` dots bounce (`motion-safe` only) in a `role="status"`
  with a screen-reader label ("Finding sources…", then "Writing the answer…").
- **Empty chat:** a centred `MessageSquareText` in a provenance-surface circle, the `font-heading` heading
  "Ask this paper", one line of `text-muted-foreground` help, and three outline starter buttons
  (`Suggested questions`: "Summarize the main contribution", "What method do they use?", "What are the limitations?")
  that ask in one click.
- **Citations:** `[C1]` is an inline `text-primary` button (4.7:1 light, 6.0:1 dark on the surface) whose visible text
  stays `[C1]`, with an `aria-label` naming the source. Its text must equal the answer's own characters: promote counts
  offsets in it. A marker with no surviving source is plain text.
- **Citation flash:** clicking a citation or a source chip scrolls the reader to the chunk and draws its rects for
  1.5 s with `bg-highlight-draft`, a `primary` outline and `mix-blend-multiply`. It pulses only under `motion-safe`.
- **Save as note:** selecting text inside one saved answer floats a small primary "Save as note" button (`Sparkles`)
  just below the selection. With nothing to anchor on it is disabled, and a `Tooltip` on a focusable wrapper says
  "Include a cited passage [C…] to anchor this note" (a disabled button gets no pointer or focus events).
- **Suggested notes** (D94): asked to write notes, the model writes `:::note` blocks, and each shows inside its answer
  as a card on the same surface, `rounded-xl bg-provenance-llm-surface p-3 ring-1 ring-provenance-llm/40`: a `Sparkles`
  "Suggested note" label in `text-provenance-llm`, the note's text (markdown and citation pills as in the answer), and
  an outline `xs` **Save** at the bottom right. Save is disabled while the answer streams and until its saved copy is
  listed; it reads `Saving…`, then `Saved · Open` (Open is a link: the reader on the note, or the Notes page's No paper
  list). A refusal is one `text-destructive` line under the card. The marker lines stay in the DOM, `hidden`, and the
  card's label, button and refusal carry `data-chrome`, so Save as note still counts offsets in the answer's own text,
  and a selection is kept inside the prose or card it starts in. An empty block shows nothing.
- **Input:** one rounded-xl `bg-glass-strong` box pinned under the list, holding a borderless auto-growing `Textarea`
  ("Question", up to `max-h-40`) and an `icon-sm` primary `ArrowUp` button ("Ask"); the focus ring is on the box
  (`focus-within`). Under it, the hint "Enter to send · Shift+Enter for a new line" (`aria-describedby`). Enter sends,
  Shift+Enter adds a line, and it is disabled while an answer streams.
- **Errors:** a destructive `Alert` inside the Q&A it belongs to, with Retry or Re-index in `AlertAction`. A mid-stream
  error keeps the partial text above it.

## Paper metadata

Pattern from ui-ux-pro-max (`search.py "critical warning banner persistent alert content page" --domain ux`): toasts are
for non-critical information and auto-dismiss, so a critical fact is not a toast. `search.py "edit form dialog modal
fields validation" --domain ux`: mark required fields, show loading then success or error on submit (severity High).
- **Retraction banner:** a destructive `Alert` (`role="alert"`, `TriangleAlert`) spanning the reader under the toolbar,
  above the pages and the right panel, never over the PDF. Opaque `bg-card`, never glass, never dismissible. Title
  "This paper has been retracted", then "Check the retraction notice before relying on its findings." and the DOI link
  when there is one. `text-destructive` on `card`, full opacity for both the title and the description (the banner's
  own class overrides `alert.tsx`'s `/90` description, which measures 4.32:1 here -- under AA): 4.8:1 light, 5.3:1 dark.
- **Edit details:** "Edit details…" (`PencilLine`) in the reader's Tools menu opens a shadcn `Dialog`:
  Title (required), Authors (`Textarea`, one per line), Year and Venue side by side, DOI, Abstract (`Textarea`), and
  a "Retracted" `Checkbox`. Save is disabled until something changed and reads "Saving…" while it runs. A refusal
  shows a destructive `Alert` inside the dialog, which stays open with the draft. Only changed fields are sent: the
  server remembers them as corrections that re-processing never overwrites.

## Resizable panels

One implementation, in `@/components`: `PanelResizeHandle` (the WAI-ARIA window splitter: `role="separator"`,
`aria-valuenow`/`min`/`max`) over `panelWidth.ts`. A panel brings its own `PanelLimits` — storage key, default,
minimum and the share of the window it may take — so two panels share the code without sharing a width.

- **Drag** the handle on the panel's left edge; or focus it and use ←/→ (16 px steps); double-click or Enter goes
  back to that panel's default. A 2 px `primary` line shows on hover (60%), focus and drag.
- **The grid track** comes from `panelTrack`, a CSS `clamp()`, so a remembered width still fits after the window
  shrinks; the handle clamps as it drags. The chosen width is remembered in `localStorage`, per panel.
- **A panel not flush to the window** passes `inset`, the padding between its right edge and the window's, so the
  drag maths stays right.

| Panel | Name | Default | Min | Max share | Key |
|---|---|---|---|---|---|
| Reader, Notes \| Chat (`READER_PANEL`) | "Resize panel" | 360 | 320 | 60% | `paperlab-panel-width` |
| Charts preview (`CHART_PREVIEW`) | "Resize preview" | 440 | 320 | 50% | `paperlab-chart-preview-width` |
| Manuscript PDF (`MANUSCRIPT_PDF`) | "Resize PDF" | 520 | 360 | 60% | `paperlab-manuscript-pdf-width` |

## Manuscript editor

`#/manuscripts/:id[?file=]`, lazy-loaded so CodeMirror stays out of the main bundle. Three panes in the shell, tab order
left to right: files, outline and final steps (14 rem) | the source (CodeMirror, LaTeX highlighting) | the PDF
(`MANUSCRIPT_PDF`, keeps its width while loading). The source header holds the save state (`aria-live="polite"`:
"Saved", "Saving…", "Unsaved changes", "Changed in another tab") and Compile, which shows a spinner and is disabled
while it runs. Autosave fires 1 s after the last keystroke; Ctrl/Cmd+S saves, then compiles.
- **Errors:** a compile failure shows in the PDF pane's `role="alert"` (a friendly sentence, or `file:line message`),
  with a red dot in the source gutter per line. A save conflict is a `role="alert"` banner over the source with two choices, "Keep my version" (saves
  the user's text over the newest server version) and "Load theirs"; the user's text is never dropped without a click.
  Text a closed file could not save is kept (outliving the page, until saved or "Load theirs") and shown as an
  alert with "Open it"; reopening it against a newer server version is a conflict, never a silent overwrite. The
  browser asks before the tab is closed while anything is unsaved. A network or 5xx failure retries every 5 s, up to
  6 times; a 4xx shows its message and stops.
- **Theme:** CodeMirror is styled from the app's tokens (`--background`, `--foreground`, `--muted`, `--primary`,
  `--accent`, `--ring`), so it follows light and dark with the rest of the window; no bundled theme package.
- **History** (toolbar) lists snapshots; restoring asks inside the dialog, never with a browser prompt.

## Notifications

Passing notices use [Sileo](https://github.com/hiaaryan/sileo) (`sileo` on npm, pinned 0.1.6), the one toast library
here. Don't add another or write a custom toast. `<Notifications />` (in `main.tsx`) mounts it once, top right under the
toolbar; call `sileo.success({ title, description })` (or `.info`, `.error`, `.promise`) from anywhere. The first use is
"DOI copied" from Copy DOI (result preview and manual acquisition), which had no confirmation before.

- **Use it for:** something finished or happened that the reader doesn't have to act on, and can miss without harm: a
  file saved, something copied, a background job done, away from the place it happened.
- **Keep an `Alert` or a `role="status"` line for:** a critical fact, an error, anything the reader must act on or may
  need to read again, and a notice that belongs beside the thing it is about. A toast disappears, so it is never the only
  record of a failure.
- **Writing one:** a sentence-case title of two or three words saying what happened ("DOI copied"), and an optional
  description with the thing itself (the DOI). Sileo shows it for 4 s in a `polite` live region, so focus never moves.
  Existing inline notices move only when a change already touches them.
- **Sileo's own colours, unstyled** (owner, 2026-11-07, after three passes at glass toasts: "we failed with the glass
  effect on the toast, keep the toasts with their default colours"). PaperLab adds no CSS, filter or `fill` to the
  Toaster, no `[data-sileo-*]` rules. It does pass the app's theme (`theme` from `useTheme`), so Sileo picks its own
  matching colours: a dark pill on light pages, a light one on dark pages. Without it, dark mode drew the app's light
  text on Sileo's default white pill. Don't try glass on the toasts again without the owner asking. What was tried, so it isn't repeated: frosting and bending the page behind Sileo's blob through a
  mask on the toast (a blur layer inside the toast can't work, since the toast is a backdrop root). Even with a lens
  shaped from each toast's outline, the result looked like white or dark plastic, not glass.
- **Known gap:** Sileo colours the title by state (green, blue...), and on its light pill (dark mode) some of these
  fall under 4.5:1. The owner chose the default look; if contrast becomes a problem, change the title colour only,
  not the toast.

## Motion

From ui-ux-pro-max (Quick Reference §7): 150–300 ms, ease-out on entry, opacity and transform only, no layout shift,
one or two moving things per view. Tokens live in `@/components/motion` (built on `tw-animate-css`); use them, not
one-off animation classes.
- **Everything is `motion-safe`.** With the OS set to reduce motion nothing moves, and the PDF canvas shows without a fade.
- **`popIn`** (fade + grow from 95%, 200 ms) for pop-ups, with an `origin-*` class pointing at where they come from: the
  highlight hover card and "Save as note" (`origin-top-left`), the note composer (`origin-top`).
- **`slideUpIn`** (fade up 8 px, 300 ms) for a new list item, once: a note card created in the last few seconds
  (`isFresh(created_at)`), in the reader or on a workspace's Notes tab, and the chat answer being asked now. Items loaded
  from the server, or re-shown by a filter, stay still.
- **Paper search** (the one exception to "re-shown by a filter stay still", asked for 2026-09-17): a row the search brings
  back plays `fadeIn`, 40 ms after the row above it (at most 240 ms), with `fill-mode-backwards`, then drops the class
  so a tab panel shown again doesn't replay it. Rows from the server (first load, an upload) and rows still on screen
  while the query changes stay still. The count and clear button and the no-match card use `popIn`.
- **`fadeIn`** (300 ms) for the library, workspace and reader pages, the reader's Notes / Chat panels and the workspace
  home's Papers / Notes / Chat panels (it replays each time a panel is shown).
- **The PDF canvas** fades in (300 ms) once it has drawn, instead of flashing from blank.
- **`pressable`** (scale to 97% while held) on filter chips, starter questions, source pills and the send button.
- **`delayedIn`** (hidden for 150 ms, then a 200 ms fade) on the page and panel loading placeholders ("Loading…",
  "Loading page…", "Loading references…", "Loading the data…"), and on a page title only while it still reads
  "Loading…". Most screens load in under 75 ms, so the placeholder never shows; before, it flashed for a few frames.
  The loading lines inside a `CommandEmpty` (Add papers, Attach chart, Add model, the data picker) don't carry it yet:
  that element stays mounted while its text changes, so it needs a `<span>` of its own.
- **Page cross-fade:** a hash change to another page runs as a view transition (`withViewTransition`, called by
  `useRoute`'s one `hashchange` listener): the browser cross-fades the old page into the new one with its own 250 ms
  fade, instead of the old page vanishing and the new one fading in from the bare background. Picking a theme does the
  same. A change of query only (a reader or workspace tab, a note or chunk target; `samePage`) swaps at once: its panel
  fades in by itself, and the page takes no clicks while a transition runs (`pointer-events` on `::view-transition`
  doesn't change that in Chromium).
- **Hover colours** ease with `transition-colors duration-150`; a hand-rolled row or link that changes colour on hover
  carries it too.
- **No exit animations** (they need the element to outlive its unmount). The page cross-fade is the one outgoing fade,
  and it is the browser's snapshot of the old page, not the element itself.
- **Tooltips on adjacent triggers** (the source pills) use `TooltipProvider disableHoverableContent`: a hoverable wide
  tooltip keeps its "pointer heading to the tooltip" zone over the next pill and shows the wrong explanation.
- **E2E:** `e2e/motion.spec.ts` checks `animationName` (`enter` or `none`) under both motion settings, and records each
  view transition with what was on screen when its update finished. Hover tests move the mouse like a person
  (`glideTo`: many small steps, then a rest); instant jumps confuse Radix's pointer tracking.

## Waiting

Fix the wait before dressing it. Measured 2026-09-18 on the owner's library (headless Chrome, `e2e/loading.spec.ts`
keeps each rule):
- **One PDF.js worker** (`pdfWorker` in `reader/pdfjs.ts`) serves every document, the reader and the library preview
  alike, passed to `getDocument({ worker })` so a task's `destroy()` never ends it. A worker per document cost ~250 ms on
  every open: a paper took ~550 ms to show its pages, now ~50–120 ms.
- **Plotly starts loading when a chart looks likely** (`loadPlotly.ts`): as the Charts list opens, or when the pointer or
  focus reaches any `a[href^="#/charts/"]`. It still loads on first use (4.6 MB), so a session without charts never
  fetches it; the first chart no longer waits ~1 s for it.
- **No skeleton for a wait under 150 ms**: `delayedIn` (see Motion) keeps the placeholder out of sight.

## Workspaces

Patterns from ui-ux-pro-max: `search.py "sidebar navigation workspace project list rename delete" --domain ux` (tab
order matches visual order, severity High), `search.py "active navigation state hover actions destructive
confirmation" --domain ux` (highlight the active nav item; confirm before delete, High) and `search.py "dialog
command searchable list dropdown submenu checkbox" --stack shadcn` (Command for a searchable list rather than an
Input with a custom dropdown; Dialog for modal content, High).
- **Sidebar:** the workspaces section of the shell's rail (see Shell): a nested `nav` ("Workspaces") under an
  uppercase `text-xs` label, then a ghost "New workspace" (`Plus`). With more than 7 workspaces it shows the 6 most
  recent (last opened in this browser, else newest; the current one always) in alphabetical order, so opening a listed one
  moves nothing. **All N workspaces** (`ChevronDown`, `aria-expanded`) opens the full list in place, with "Import
  package…" under it; **Show fewer**, or picking a workspace, folds it. It is the one part of the rail that can outgrow
  it, so it takes the rail's scroll. Rows share the rail's own style (`railItem` in
  `@/components/nav`): the active one has `aria-current="page"`, `bg-primary/10` and the same 3 px `primary` inset bar
  as the previewed paper row. Each workspace's `EllipsisVertical` "Workspace actions" button stays invisible until its row is hovered
  or focused, like the rows' delete icon.
- **Names:** create and rename are an inline `Input` ("Workspace name"): Enter saves, Escape cancels, leaving it blank
  cancels. A refusal is a `role="alert"` line under the field in `text-xs text-destructive`: "Enter a name" or "A
  workspace with this name already exists". Delete asks with `window.confirm`, like papers and notes, and says
  "Papers and notes stay in your library".
- **Paper rows:** one row component everywhere (`PaperList`). Its `EllipsisVertical` "Paper actions" menu holds the
  "Add to workspace…" submenu (`DropdownMenuCheckboxItem`s that stay open while ticking), the Reading submenu, on a
  workspace home "Remove from workspace", and last, after a separator, the destructive "Delete from library…" (asks with
  `window.confirm` first). Rows have no trash icon of their own (#299). The right-click menu shows the same items.
  A row is the title, the byline and, only when there is something unusual to say, a line of labels (`UnusualBadges`):
  "Retracted", "No PDF yet", "Abstract only" / "Metadata only", "Preprint", "Not peer-reviewed". A published, full-text
  paper shows none. The side panel (`PaperPreview`) keeps the full set (`SourceBadges`) and the page count.
- **Paper search:** `PaperList` opens with a search bar (`PaperSearch`), so the library and every workspace's Papers tab
  get it. A shadcn `InputGroup` on glass (`h-10 rounded-xl border-glass-border`): a `Search` icon that turns `primary` while
  the field has focus, the `type="search"` field "Search papers" (placeholder "Search by title, author, year or venue";
  the browser's own clear icon hidden), then a `role="status"` `.search-count` ("4 of 18", `text-xs tabular-nums`, " papers" for
  screen readers; no `aria-label`, which some would read instead) and a ghost `X` "Clear search" while a search is on. Both
  clear buttons put the cursor back in the field. Esc clears. Each word typed must start a word of the title,
  an author, the year or the venue, ignoring case and accents (`matchesPaper`). Nothing matching swaps the rows for
  `.no-matches`: the library's dashed empty-state card with `SearchX`, "No papers match “…”", "Check the spelling, or try
  an author's surname or a year." and an outline "Clear search". The preview
  hides until something matches.
- **Workspace home:** the workspace name is the shell's title (and takes focus on arrival, so a keyboard user lands
  somewhere after the page remounts); "N papers · M notes" is the status bar. Six tabs (since #299), shadcn `Tabs`
  kept in the hash, all `forceMount`ed: Papers · Notes · Chat · Evidence · Write · **Systematic review**. A review
  step's URL value (`?tab=search|tree|acquisition|screening|reading|prisma`) opens Systematic review on that step, so
  old links still work. Systematic review is a step bar ("Review steps": 1 Search & screen · 2 Get PDFs · 3 Full-text
  review · 4 Reading list · 5 PRISMA report, counts as badges and in the names), the active step's one-line purpose,
  then the step. The snowball tree is step 1's second view ("Step 1 view": Results / Snowball tree). The tab reopens
  the step last shown on the page. Papers: the **Add papers ▾** menu is the view's one primary button.
- **Add papers ▾ (since #299):** one `DropdownMenu` button (`AddPapersMenu`) for every way in. Each item has a muted
  second line: Add from library (workspace only, off when read-only), Upload PDFs (off while an upload runs; the
  trigger then reads "Uploading…"), Find by DOI or title, Import from Zotero. The dialogs and the file input sit outside
  the menu, so they outlive it. The library uses the same menu without Add from library; beside it a ghost
  **Check an idea** opens the novelty check ("Has this been done?") in a dialog.
- **Search & screen:** a result row is a title, its byline and **one status**: the reader's decision, else the AI's
  ("AI: include 5/5", with "· check" for any warning), else "Unreviewed". Everything else about a result is in the side
  panel, what you read to decide first and where it came from last; below `lg`, where there is no panel, the row's ⋮
  menu says the AI's full words and accepts them. Above the list: Search setup (one fold), the open run (one line, with
  Details), and **one** toolbar: select all, filter, count, Sort, Suggest with AI, Import, and More (Clear old results).
- **Problems on one line:** a problem is one line naming what failed and what it means, with the button that fixes it
  beside it ("Semantic Scholar gave up. Results may be missing." + Open Paper sources; a model error + Choose a model).
  No button when nothing in the app fixes it. Reasons and counts go in Details.
- **Add from library:** a `Dialog` ("Add papers") on strong glass with a `Command` checklist of library papers not yet in the workspace.
  The item's check mark is `data-checked`; the footer's primary button counts the choice ("Add 2 papers").
- **Tab bar as liquid glass** (owner, 2026-11-07: "a glass effect and an animation between tabs; slow it down and show
  the glass"). `WorkspaceTabBar` draws the bar as tinted glass with a lit edge. It has no blur of its own: a blurring
  bar would be a backdrop root and blind the pill.
  - One glass capsule (`data-tab-thumb`) marks the active tab, whose own fill and shadow are off. It glides to a new
    tab in 650 ms with a slight springy overshoot (`cubic-bezier(0.34, 1.3, 0.64, 1)`). That is slower than the
    usual 400 ms ceiling on purpose. It is placed before the first paint, so it never slides in on load, and it
    jumps under reduced motion.
  - Where light bends (Chromium, glass on, the Buttons area on), the capsule is a clear lens over the labels
    (`#lg-tab-thumb`): no frost, so the active label stays sharp, and a 6 px rim that bends and colour-splits the
    labels it slides across. Its strength follows Settings → Glass. The filter is sized relative to the pill, so it
    fits while the pill stretches mid-slide.
  - Below `md`, under reduce transparency, and in Safari and Firefox, it is the plain glass pill behind the labels.
- **Notes tab:** papers in title order, each an `h2` over a two-column grid of read-only note cards. A card is one link
  (`a.workspace-note`) to the reader focused on it: provenance badge and page, the quote (2 lines, full text in `title`,
  as "Quotes stay short"), the body (6 lines). AI notes keep `bg-provenance-llm-surface`. No filter chips: the reader's
  Notes tab has them, and this tab only points into the reader.
- **Chat tab:** the reader's `ChatPanel` in a glass card, under the `.chat-scope` line ("2 papers (1 not indexed) · 3
  notes"). Answers look as in the reader (the reader's Chat section): short pills `C1`, `C2`, … then `N1`, … for cited notes, with
  the words behind hover and focus. On a workspace the words name the paper: `Source 1: Karpukhin 2020, page 3,
  section “Method”` for a passage, and `N1 · You · BERT p.4` over "The AI used this note. Click to see it in the
  paper." for a note (`describeSource`, with `paperLabel`: the first author's surname and year, the surname alone
  without a year, else the title cut to 24 characters, as in the prompt the model sees). "Using 58 of 64 notes (newest
  first)" is a `text-xs text-muted-foreground` line under the pills. Citations and pills navigate (`location.hash`, so
  Back returns to the answer): `[C…]` to the reader flashing the passage, `[N…]` to the reader focusing the note. The
  empty chat is "Ask this workspace" with starters that look across its papers. An empty workspace disables the
  starters and the question box, and the hint under the box says "Add papers to chat with this workspace."

## Notes page

Patterns from ui-ux-pro-max (`--domain ux`): *Empty States* ("filter select list page empty state"), *No Results*
("checkbox list dialog search"), *Submit Feedback* ("inline status notice"), *Back Button*.

- **Where:** `#/notes`, from a **Notes** rail item (`StickyNote`) in `NavRail`, right after Charts. The shell is
  `AppShell`'s standard pattern (see Shell): title "Notes", no `back` (a top-level view, not a drill-down), a
  `Label`led "Paper" `Select` (`w-64`: All notes, No paper, then the library's papers by title) in the toolbar's
  actions, and a note-count line in the status bar. Content is capped `max-w-5xl`, left-aligned, not centred.
- **Cards:** the reader's `NoteCard` in a two-column grid, with no paper context: instead of a quote and a page, the
  note's papers as `.note-paper` chips (`rounded-full bg-muted px-2 py-0.5 text-xs`, truncated at `max-w-60` with the
  title in `title`), each opening the reader focused on the note, or a muted "No paper". Edit, colour, Attach chart,
  Papers and Delete work as in the reader.
- **Empty and failed:** one muted sentence per filter (`.notes-empty`), never a blank page; a failed load is
  `LoadError` with Retry.
- **Papers dialog:** the "Add papers" pattern — glass `DialogContent`, title "Papers", a cmdk search ("Search papers",
  "Search your library…") over the library, each option a title and its year (`tabular-nums`) with the shared check
  mark (`aria-checked`, `data-checked`). Unticking a paper the note is highlighted on shows an `Alert` (`.unlink-warning`)
  "Its highlight on p. {page} in {title} will be removed." before Save. Footer: outline Cancel, primary Save. A failed
  save stays in the dialog as a destructive `Alert`. Not on the hover card: the panel and the Notes page have it.
- **Moved to Notes:** when a Papers save takes a note off the paper open in the reader, its card leaves the panel and a
  `role="status"` line (`.moved-notice`, `rounded-lg bg-muted px-3 py-2 text-sm`) at the top of the panel says "Moved
  to Notes", Notes linking to `#/notes`. It stays where the change happened, so it is not a toast.

## Data and charts

Patterns from ui-ux-pro-max (`search.py "editable data grid spreadsheet table cell editing" --domain ux`: wide tables
scroll inside their own wrapper; `search.py "chart builder configure series live preview form" --domain ux`: every
field labelled, loading then success or error on save; `--stack shadcn "select popover toggle group dialog form"`:
shadcn `Select`, never a native select) and the dataviz skill (below).
- **Data tab:** the reader's third tab. A `article.dataset-card[data-dataset-id]` per dataset: `Table2` (table) or
  `Hash` (numbers) icon, the name (truncated, full text in `title`), "p. 7 · 3 rows × 4 columns" or "5 numbers", then
  ghost buttons "Show in paper" (`Crosshair`, tables only), "Open" (a link to the dataset page) and "Quick chart"
  (`ChartColumn`).
- **Capture table:** "Capture table" (`Table2`) in the reader's Tools menu; while on, a pressed button of that name in
  the toolbar, with an `X`. While on, the
  pages show a crosshair, text can't be selected, and dragging draws a `.capture-box` (2 px `primary` outline,
  `primary/10` fill, never glass). Escape or the toggle leaves the mode. Releasing opens the "Capture table" dialog
  (`max-w-5xl`, strong glass): the PDF crop rendered with PDF.js at 2× (`.capture-crop`), a "Table name" field
  pre-filled from the caption, the grid editor, and Cancel + primary "Save table". Saved tables draw a 1 px
  `primary/40` `.table-region` outline and a `.table-marker` (`Table2`, 14 pt) inside its top-right corner, in fixed
  light colours in both themes (`bg-white/90`, `ring-1 ring-blue-600/40`, a `blue-600` icon) since the page stays
  white; clicking the marker opens the Data tab. The marker is found by position like highlights (the text layer covers the page).
- **Grid editor:** a shadcn `Table` in an `overflow-auto` wrapper. Header cells are inputs "Column N name" with a
  "Column N actions" menu (Merge with next column, Split after first word, Fill down, Set unit…, Insert column left,
  Insert column right, Delete column). Each body row starts with a "Row N actions" menu (Use as header, Insert row
  above, Insert row below, Delete row). Body cells are borderless inputs "Row R, column C" (`tabular-nums`). An edited
  cell has `data-edited="true"`, a 1 px dashed `outline-muted-foreground/60` (offset 1 px) and
  `title="Edited: extraction read “…”"` (never colour alone: the tooltip says it; there is no legend). "Add row" and "Add column" are ghost
  buttons under the table.
- **Numbers:** "Add as number" (`Hash`) in the draft menu (after "Add note…") and as a ghost button in the note composer.
  It opens the "Add as number" dialog: "Label" (required), the numbers found in the selection as a `radiogroup`
  "Number found" of outline chips (`88.5 ± 0.3`), "Value" and "± error" fields filled from the chosen chip, "Unit"
  filled from the word after it, and primary "Add number". A captured number is underlined on the page with a
  `.number-mark`: a 2 px dashed bottom border in fixed `slate-900/60` in both themes (it sits on the white page),
  never violet (AI) and never a highlight fill.
- **Charts page (`#/charts`):** the library's layout exactly — the list and "My data" in a
  `lg:grid-cols-[minmax(0,1fr)_22rem]` grid with the preview sticky beside them, filling the pane (no `max-w-*`, or
  the cap would come out of the list). The title is "Charts" and "N charts · M datasets of your own" is the status
  bar, with ghost "New dataset" and primary "New chart" in the toolbar. A glass list of `.chart-row[data-chart-id]`:
  type icon, title, sources in muted text ("BERT, XLNet, My data"), `chartMeta` ("Used in N notes · edited 2 hours
  ago"), and a "Chart actions" menu (Edit, Rename, Duplicate, Delete). Rename is an inline `Input` "Chart title"
  (Enter saves, Escape cancels, blank cancels). Delete asks with `window.confirm`, saying how many notes show the
  chart and that they are kept. Below, "My data": a list of `a.own-dataset` links. Charts is a rail item
  (`ChartColumn`), above the workspaces.
- **Chart preview:** `aside.chart-preview` "Chart preview", the same shape as the library's `.paper-preview` and on
  the same rules: it follows hover (after 150 ms, so skimming the list doesn't fetch and draw every row it crosses)
  and focus (at once, so the keyboard keeps up), falls back to the first chart so it is never empty, and is
  `hidden lg:block` because a touch screen has neither. The previewed row wears the same `lg:bg-primary/5` and 3 px
  `primary` inset bar as a previewed paper. Inside: the drawing (`ChartView`, `height=220`, `staticPlot`, no data
  table — clicking a point belongs on the chart's own page), the title, its sources, `chartMeta`, and an outline
  "Open chart". The list carries only a summary, so the spec is fetched per preview (`useChart`) and cached; the
  box keeps its height while it loads, so the panel never jumps.
- **Preview width:** dragged from its left edge ("Resize preview", see Resizable panels). The drawing grows with it
  (`previewChartHeight`: 0.62 of the width, between 200 and 480 px), so the space goes to the chart rather than to
  margin, and the title and "Open chart" stay in view.
- **New dataset:** a dialog with shadcn `Tabs` "Type" (name + column count → an empty grid), "Paste" (a `Textarea`
  "Pasted data" for tab-separated or CSV text) and "Upload CSV" (a native file input "CSV file"), a "Dataset name"
  field, and primary "Create dataset"; it opens the new dataset's page.
- **Dataset page (`#/datasets/:id`):** "← Back" (to the paper's Data tab, or the Charts page for own data), the name as
  an inline-renameable `h1`, the source line, the grid editor, and a sticky footer with "Delete dataset" (destructive
  ghost), "Quick chart" and primary "Save". Saving a grid that drops columns charts use opens an `AlertDialog`-style
  shadcn `Dialog` "Charts use this data" listing those chart titles, with Cancel and destructive "Save anyway". A
  focused cell from a chart point (`?row=&column=`) is scrolled to and focused once.
- **Chart page (`#/charts/:id`):** the shell with `back` to Charts, the title as an inline-renameable `h1` in the
  toolbar, then ghost "Edit" and a "Chart actions" menu (Rename, Duplicate, Add to note…, Delete). "Used in N notes"
  is the status bar. The chart sits in a glass card.
- **Chart view:** `.chart-view[data-chart-type][data-series-count]`, at least 360 px tall including the axis band. While
  data refetches, including while a changed spec's data loads, the last drawing stays at `opacity-60` (no skeleton),
  still compiled from the spec that drew it, and warnings stay hidden until the new data arrives. A warning shows
  above it as `.chart-warning`
  (`role="status"`, `TriangleAlert`, text on `muted`). Plotly's mode bar keeps only "Download plot as PNG", a "Download
  SVG" button and "Reset axes"; `displaylogo: false`. Hover shows the raw text first, "· edited" when edited, then the
  series and label, then the source. Clicking a bar, point or cell opens its source. Under the chart, a ghost "View
  data table" toggle (`aria-expanded`) shows a shadcn `Table` with `aria-label="Chart data"`.
- **Builder (`#/charts/new`, `#/charts/new?dataset=`, `#/charts/:id/edit`):** two columns, controls (`22rem`) and the
  live preview. Chart type: three `role="radiogroup"`s labelled by their group, each type a toggle chip with its icon.
  Series: one `.series-card` per series ("Series N" name input, "Data" picker (a `Command` dialog "Choose data", grouped
  by paper, "My data" last), "X", "Y", "Z", "Error bars" `Select`s whose items show sample values, "Rows" checkboxes in a
  collapsible, "Colour" swatches named "Colour 1"…"Colour 6", "Trend line" `Select`, "Multiply by" number input, and a
  "Remove series" icon button); ghost "Add series". Grid charts show "Data", then their column pickers. Axes: "X axis
  label", "Y axis label", "Y axis scale" `Select`; layout: "Bar mode" (Grouped/Stacked) and a "Small multiples"
  checkbox; "Chart title". Footer: primary "Save chart"; when editing, primary "Save changes" and outline "Save as copy",
  with "Used in N notes, which will show this change" when N > 0. A refused save shows the server's message in a
  destructive `Alert` above the footer.
- **Charts in notes:** a note card shows each chart as `.note-chart[data-chart-id]`: its title as a link to the chart
  page, a small static plot (`staticPlot`, 160 px tall) drawn once the card scrolls into view, and a "Remove chart"
  icon button. The card's footer gains ghost "Attach chart", opening the "Attach chart" dialog (`Command` "Search
  charts"). The chart page's "Add to note…" creates the note and shows "Added to a note in N papers" with a link to the
  first; a chart of only your own data shows "This chart only uses your own data, so there's no paper to note it in.
  Attach it to a note instead."
- **Colours:** the series palette and blue ramp in Global Constraints (validated with the dataviz checker on `card`
  surfaces). Several series colours are under 3:1 on the surface, so every chart keeps its legend (2+ series) and its
  data table view.

## Settings

Patterns from ui-ux-pro-max (`search.py "settings page sidebar navigation grouped sections" --domain ux`: the current
section is visually indicated, and a long page keeps its navigation in view).

- **One section at a time.** `#/settings/<section>` renders exactly one of Model connections, Paper sources, Search,
  Desktop app and Connect Claude. `#/settings` opens the first; an unknown section opens the first too, rather than
  falling back to the library, since the address is still Settings.
- **The section list** is a `nav` labelled "Settings sections", a `ul` of links using the shell's own `railItem`
  style, each with its lucide icon and `aria-current="page"` when open. It is 14rem wide beside the content from
  `sm:` up, sticky at `top-6` so it stays in view down a long section, and stacks above the content below `sm:`.
- **Desktop app** is listed only inside the desktop app (`useDesktop()`), and its address falls back to the first
  section in a browser.
- The content column keeps the reading width (`max-w-3xl`) it had as one long page; only Glass is wider (`max-w-6xl`),
  for its sliders and live preview side by side.

## Model connections

Patterns from ui-ux-pro-max (`search.py "form password input masked secret test connection feedback" --domain ux`:
loading then success or error on submit; `search.py "destructive confirmation delete dialog" --domain ux`: confirm
before deleting; `search.py "progress bar long running download status" --domain ux`: a progress bar for long work;
`search.py "dropdown select model picker empty state" --domain ux`: an empty state names the fix and links to it;
`--stack shadcn "select dialog form password input radio group"`: shadcn `Select` and `Dialog`, never native ones).
- **Settings page (`#/settings`):** the shell with the h1 "Settings", its content in a `max-w-3xl` column, then two
  `section`s labelled by their h2: "Model connections" and "Search". Settings is reached from the rail, where it is
  pinned to the bottom with Connect Claude (see Shell), not from a per-page header.
- **Model connections:** the h2 row ends with the view's one primary button, "Add connection" (`Plus`). With none, a
  dashed box says "No model connections yet. Add Ollama, Anthropic or any OpenAI-compatible server." Each connection is
  an `article.connection-card[data-connection-id]` on glass (`glass`, `ring-1 ring-glass-border`, `rounded-xl p-4`):
  the h3 label (truncated, full text in `title`); a muted line "OpenAI-compatible · openrouter.ai" (kind, then host;
  Anthropic shows api.anthropic.com); a `.cloud-tag` outline `Badge` "Cloud" (`Cloud` icon) or "Local" (`HardDrive`
  icon), so it never rests on colour; and, except for Ollama, `.key-hint` "•••• T123" (`font-mono tabular-nums`) or
  "No key". On the right: outline "Test" (`PlugZap`, "Testing…" while it runs) and icon buttons "Edit connection"
  (`Pencil`) and "Delete connection" (`Trash2`, muted until hovered, asks with `window.confirm`: "Delete "<label>" and
  its models? Saved answers keep their model names."). The test result is a `role="status"` `.test-result` line under
  the header: `CircleCheck` + "Connected · 12 models", or `CircleAlert` in `text-destructive` + the reason. Every
  other action on the card (default, remove, delete, delete from disk) reports its own refusal on that same line,
  clearing whatever was there before. A cloud
  connection shows "Passages and notes from your library are sent to <host>" (`Info` icon, `text-xs text-muted-foreground`).
- **Models on a card:** a shadcn `RadioGroup` "Default model" (`asChild` over the `ul`, so the rows are really in a
  list) whose rows are `li.model-row[data-model-id]`: the radio
  (named by the model name), the name (`font-mono text-sm`, truncated), an icon button "Remove <name> from chat" (`X`)
  and, on Ollama, "Delete <name> from disk" (`Trash2`, asks first). None yet: "No models in chat yet." A ghost "Add
  model" (`Plus`) opens the "Add a model" `Dialog`: a `Command` with the input "Search or type a model name" over the
  provider's own list (fetched when the dialog opens: "Loading models…", or a destructive `Alert` with the reason),
  models already in chat left out, and last an item `Add "<typed>"` whenever the typed name isn't listed. When the
  server has no list, a muted line says "No model list here; type model names by hand" and only that item shows.
- **Ollama pull:** under an Ollama card's models, an inline form: `Input` "Model to pull" (placeholder `qwen3:8b`) and
  outline "Pull" (`Download`), disabled while a pull runs. While pulling: shadcn `Progress` with
  `aria-label="Pulling <name>"` (its value from `describePull`; indeterminate until Ollama reports sizes) and the status
  line under it (`text-xs tabular-nums`). Done: the model is in the list and the line says "Added <name> to chat". An
  error shows in a destructive `Alert`.
- **Connection dialog:** a shadcn `Dialog` on strong glass titled "Add connection" or "Edit connection". Each field has
  a visible `Label`: "Kind" `Select` (Ollama, Anthropic, OpenAI-compatible; disabled when editing); for
  OpenAI-compatible a "Preset" `Select` (OpenAI, OpenRouter, Groq, Mistral, DeepSeek, Gemini, LM Studio, Custom) that
  fills Name and Base URL; "Name"; "Base URL" (`type="url"`, hidden for Anthropic, Ollama starts at
  `http://host.docker.internal:11434`); "API key" (`type="password"`, `autoComplete="off"`, hidden for Ollama). Editing
  a keyed connection shows "•••• T123" with outline "Replace key" (shows the empty key field) and ghost destructive
  "Remove key" (the line then reads "The key will be removed"). A stored key is never put in a field. Footer: Cancel and
  primary "Save connection" ("Saving…"). A refusal shows the server's message in a destructive `Alert`; the dialog stays open.
  Moving a keyed connection to a different host warns "Changing the address removes the saved key." near the key field
  (the owner can type a new key in the same save to keep the connection working): the server drops a stored key on any
  PATCH that moves the address to a new host unless a fresh key comes with it.
- **Chat model picker:** in `ChatPanel`'s composer, in the row under the question box and before the hint: a small
  shadcn `Select` (`size="sm"`, `aria-label="Model"`, at most `14rem`, truncating) whose items read `name · connection`,
  with a `.cloud-tag` "Cloud" badge on non-local ones, then a separator and "Manage models…" (opens `#/settings`).
  With no models at all, the row shows the link "Set up a model" (`Settings2`) instead, and the question box is
  disabled with the hint "Set up a model to chat." When the list can't be loaded at all, asking stays open (the
  server's own default answers) and a muted line says "Couldn't load your models; using the default."
- **AI mark:** its tooltip and screen-reader label read `AI · <model> · <connection> · prompt v<N>` (`aiMark`);
  answers saved before connections read `AI · <model> · prompt v<N>`.
- **Refusals:** `no_model` and `embedding_model_changed` alerts carry an outline "Open settings" link in `AlertAction`;
  `model_not_found` offers Retry, which asks with the dropdown's fallback. `search_not_set_up` reads "Search isn't set
  up, so this can't be searched yet." with the `DownloadSearchModel` block under the message and no Retry (ask again
  once the status line says ready). `search_rebuilding` shows the rebuild instead of its message (`rebuild: true`),
  then "Search is ready again." with Retry.
- **Search:** the section "Search" (h2) opens with the built-in search model: a `.search-model-status` line
  (`text-sm tabular-nums text-muted-foreground`, no live region) reading "Search model: not downloaded", "Search
  model: downloading… 42%" or "Search model: ready" (`statusLine`); while the model is missing, an outline `sm`
  "Download search model · 548 MB" (`Download` icon; the size is what a download would fetch now, `downloadLabel`);
  while it downloads, a shadcn `Progress` named "Downloading the search model" (`downloadPercent`); a failure in a
  destructive `Alert`, with the button back to try again. `DownloadSearchModel` is the same block wherever it shows
  (here: here only while Built-in is the picked source, chat's `search_not_set_up` refusal, the library notice), and
  one download per tab drives them all
  (`useSearchModelDownload`): leaving a page doesn't stop it. Patterns from ui-ux-pro-max: `search.py "download
  progress bar large file" --domain ux` (a bar for long work) and `"empty state feature unavailable"` (the message
  comes with its action). `.embedding-indexed` "indexed with nomic-ai/nomic-embed-text-v1.5 · 12,400 chunks" (`tabular-nums`).
  When some chunks came from another model, a destructive `Alert`: "N chunks were indexed with another model. Chat on
  those papers is refused until you re-index." An outline "Re-index library" (`RefreshCw`; disabled while Built-in is
  in use without its model) opens the `Dialog` "Re-index the library?" ("Every paper's passages are embedded again with
  <model>, in the background."), with Cancel and destructive "Re-index"; then a `role="status"` line "Re-indexing N
  papers in the background."
- **Search source:** Settings → Search opens with `.search-source-status` "Search source: Built-in" / "Search source:
  Ollama · nomic-embed-text" / "Search source: OpenAI · text-embedding-3-small" (`sourceLine`, `text-sm font-medium`)
  and the `.cloud-tag` "Cloud" badge when the source isn't local. Under it a shadcn `Select` "Search source" (Built-in,
  Ollama, OpenAI, Gemini, OpenAI-compatible; OpenAI and Gemini carry the Cloud tag) and one muted `text-xs` line for
  the pick (`whereLine`: "Runs on this computer. Nothing leaves it." / "Runs on <host>. Nothing leaves your network." /
  "Cloud: every passage of every paper, and every search question, goes to <host>."). "Connection" (not for Built-in)
  lists the eligible connections with their Cloud tag; with none, "No OpenAI connection yet." and an outline `sm` "Add
  OpenAI key" (`Plus`) that opens the connection dialog on that preset. "Model": a `Select` for OpenAI, the fixed name
  in `font-mono` for Gemini and Ollama, an `Input` with a native `datalist` of the server's models for
  OpenAI-compatible. Built-in picked shows the `DownloadSearchModel` block. A primary "Switch search to <label>" shows
  while the picks differ from the source in use, disabled while Built-in's model is missing or a compatible model is
  empty. It opens the glass `Dialog` "Switch search to <label>?": what goes where and its estimate (`switchDialog`; the
  notes are named, P3 = A), the pause sentence, a muted `text-xs` footnote, Cancel (nothing sent, the picker goes back)
  and Switch. A refusal shows in a destructive `Alert` inside the dialog; `embedding_model_not_pulled` adds an outline
  "Pull nomic-embed-text · 274 MB" (`Download`) with a `Progress` "Pulling nomic-embed-text", then switches by itself.
  While a switch or a re-index runs, `.search-rebuild`: "Search is being rebuilt with OpenAI: 12 of 20 papers."
  (`rebuildLine`, `tabular-nums text-muted-foreground`), a ghost `xs` "Try again" next to it (a stalled rebuild can
  leave nothing in `source_error`, so this is the always-available, low-key way out — `missing_only` retry is a no-op
  once nothing is actually stuck), and a `Progress` named "Rebuilding search"; the status polls every 2 s meanwhile. A
  `source_error` shows a destructive `Alert` "Some papers couldn't be embedded: <reason>." with
  an outline `xs` "Try again" (never asks first). With a cloud source, the Re-index dialog says what it sends again
  (`reindexDialog`). Patterns from ui-ux-pro-max: a bar for long work (`"progress bar long running download status"`),
  confirm before an irreversible or costly action (`"destructive confirmation delete dialog"`).
- **Where search is needed while it is rebuilt:** chat's `.chat-error` shows the static "Search is being rebuilt." and
  no Retry, with `.search-rebuild` and the `source_error` alert as siblings under it (outside the alert, `role="alert"`,
  so its 2 s poll doesn't re-announce the whole thing); once `rebuild` is null, "Search is ready again." with Retry.
  The library's `.search-notice` and the graph header show the same line, muted. M23's not-set-up notices (chat and
  library) end with a muted link "Use another search source" (`#/settings/search`).
- **Library notice:** while no search model is downloaded and some ready paper is too long to chat with whole
  (`showSearchNotice`: `model_present` false and `papers_needing_search > 0`), one `.search-notice` row sits at the top of
  the library's pane, above the paper list: the muted line "Search isn't set up: long papers and workspaces can't
  be searched yet." (`text-sm text-muted-foreground`) and the `DownloadSearchModel` block. Not an `Alert`, not glass:
  it is information, not an error. It goes away once the model is here.
- **Chat panel details:** `.chat-cite` has `outline-none focus-visible:ring-2 focus-visible:ring-ring`. While an
  answer streams, the list stays at its bottom if it was there. "Save as note" stays inside the panel
  (`saveButtonPosition`) and re-measures when the panel changes size or is shown again.
- **Follow up:** a saved paper answer's meta row ends with a ghost `xs` **Follow up** (`CornerDownRight`). Its chip
  sits just above the question box: `Following: <question>` (`text-xs text-muted-foreground`, truncated, full text
  in `title`) and an `icon-xs` ghost × named Stop following. Follow-ups are indented one level under their thread's
  first question (`ml-3 border-l border-glass-border pl-3`); workspace chat has no Follow up.

## Paper sources

- **Section:** "Paper sources" in Settings, between Model connections and Embedding model. It holds a muted intro line,
  then the contact email, then one glass list (`divide-y divide-glass-border`, `ring-1 ring-glass-border`).
- **Contact email:** a labelled `Input` with an outline Save, disabled while blank, unchanged or saving, and a ghost
  Remove once an email is saved. It is checked on submit (`noValidate`), and the server's own message shows under the
  field (`role="alert"`, `text-destructive`). Muted help says which sources receive it.
- **Source row** (`.paper-source-row[data-source-id]`): a shadcn `Checkbox` linked to the source's name
  (`font-heading`), which saves on change and is disabled while saving. Under it, indented past the checkbox: a muted
  description; for OpenAlex, an outline "May cost money" badge (`CircleDollarSign`) and its price note; for Unpaywall
  without an email, a muted `Info` note.
- **API keys** (OpenAlex, Semantic Scholar, CORE): a password `Input` whose accessible name is "<Source> API key",
  with an outline Save key. Once a key is saved, the row shows `Key ending in 1234` (`.key-hint`) and a ghost
  destructive "Remove key" that asks first. A key is never shown back, and the field clears after saving.
- **Errors:** a destructive `Alert` under the row or field whose save failed. Loading failures get Retry, as in
  Embedding model.

## Find papers

Pattern from ui-ux-pro-max (`search.py "search results list with add button in modal dialog" --domain ux`): an empty
result suggests what to try next (severity Medium). Its "autocomplete as you type" advice is declined on purpose: a
search asks every paper source that is on, and OpenAlex costs money past a small daily allowance, so search runs on
submit.
- **Find papers:** the Add papers menu's "Find by DOI or title" (in the library and a workspace's Papers tab) opens a
  shadcn `Dialog` titled "Find papers" (`sm:max-w-2xl`, glass like Add papers). One `Input` labelled "Title, DOI, arXiv ID or
  OpenAlex ID" and a Search submit button, disabled and reading "Searching…" while a search runs. Results scroll inside
  the dialog (`max-h-[60vh]`). Sources that failed while others answered show above the results in a non-destructive
  glass `Alert` (`Info`, `role="status"`, `.search-notices`). An error that stops the search altogether is an
  `ErrorAlert`.
- **Candidate rows** (`CandidateList`, shared with the reader's Similar tab): the title (two lines, full text in
  `title`), byline · citations, then the names of the sources that found it as small muted outline badges
  (`ul.candidate-sources`, labelled "Found by"), and a `Badge`: secondary "PDF" when a free PDF is listed, outline "No
  free PDF" otherwise. Then small buttons: Add (`Plus`; "Adding…" with a spinning `LoaderCircle`, disabled while it
  runs) or an outline "In library" link to the reader, and a ghost "Open page" link (`ExternalLink`, new tab). A failed
  add shows an `ErrorAlert` under its row, and the row keeps its Add button.
- **Similar tab:** the reader's fourth tab, after Data. An `aside` labelled "Similar papers": a muted one-line
  explanation, the candidate rows, and `LoadError` with Retry when Semantic Scholar refuses. It asks only once the tab
  has been opened; suggestions stay fresh for an hour.

## Reading

Patterns from ui-ux-pro-max (`--domain ux`): *Deep Linking*, *Back Button*, *Active State*, *Disabled States* (§10, References).

- **The reader's toolbar:** back to the Library, the title (it takes all the room left), labels only for something unusual
  (`UnusualBadges`), the reading chip, what is switched on, zoom, **Tools** (`ReaderTools`, `Wrench`) and the theme. Tools
  holds what is needed now and then: Show sections ▸, Capture table, Note on figure, Edit details…, Tags (n) ▸ (by
  workspace). Without a PDF only the last two. Whatever is switched on there shows in the toolbar until it is off, and
  switching it off, or closing the dialog, puts the keyboard on Tools. Below `md` the words "Library", "Reading: …" and
  "Tools" are for screen readers only, the percentage hides, and the labels take a second line. The title keeps at least 7 rem: a lens and a drawing mode both on
  take a second line.
- **Why this paper is here:** a plain muted line under the toolbar (`.reading-context-banner`), only for workspaces that
  gave the paper a priority or a note.
- **The reader's control (since #298):** a ghost `sm` chip in `ReaderToolbar` named "Reading: <state>" ("Not started"
  when nothing is set). It opens the side panel's **Read** tab on the next pass (`nextStep`). Each pass ends with a
  footer (`PassFooter`): "Mark pass n done" (or "Pass n done ✓" + Undo), at pass 1 the **Decision** group (Keep /
  Later / Drop, `aria-pressed`), a "History" fold, and the muted line "Only you set this. PaperLab never marks a
  pass for you." (D118). The pass guide (steps, "Done when", the five Cs, **Open References**) sits in the pass's
  fold (`PassGuide`), named by what it holds: "More: background, five Cs draft, plan, sections" / "More: compare with your papers,
  guide" / "More: open problems, handout, guide". Pass 3 starts with its self check (the rebuild), so its footer has none.
- **The library:** every paper row gets the same chip (`reading-chip`, before the `.status` badge, `sr-only` "Reading:
  " ahead of the text) and a **Reading** submenu on its ⋮ menu and right-click menu (the same two radio groups as
  radio menu items, staying open on select). A `Select` beside the search bar (`sr-only` labelled "Reading") filters
  by **All papers**, **Not read yet** (pass 0, not dropped — D177 Q1 (b)), **Keep**, **Later** or **Dropped**; the
  search count line ("3 of 20") shows while either narrows the list, and the empty state offers **Clear search** and
  **Show all papers** as each applies. `PaperList` is shared, so a workspace's Papers tab gets all of this too.
- **The graph:** every hover, tooltip and label a paper shows (`graphModel.nodeLabel`) reads "{title} · Pass {n}"
  once a level is set; the panel's row shows "Pass {n}" before its link count. The decision never appears on the
  canvas (D119): fill, size and opacity keep their existing meanings.
- **The reading bridge (M30 §12):** the reader's `ReadingContextBanner` (`.reading-context-banner`, an `Alert`
  right under the toolbar) answers "why is this paper here" — every workspace a systematic search pulled it into
  (never just one), each workspace name linking to that workspace's Screening tab, with its stage-1 priority and
  note when set. Nothing renders for the common case of a paper never searched for. A workspace's **Reading list**
  (step 4 of Systematic review) is the mirror view: `.reading-queue`, one row per stage-2-included, already-imported
  paper of the active run (`?run=` in the URL, same convention as Search) — a title link to the reader, its
  priority, and a `.reading-chip` (the library's own `readingChip()`, reading "Not started" once nothing is set
  yet) so a survey's progress reads at a glance. A hit included in stage-2 but not yet imported never shows a row
  here — that's still acquisition, not reading.

## References

- **References:** inside the reader's **Related** tab (Cited / Citing / Similar). An `aside` labelled "Related": a muted one-line
  explanation ("What this paper cites, and what has cited it since — ranked for your library."), a compact **Cited** /
  **Citing** switch (shadcn `Tabs`, default variant — already compact at `h-8`, no separate size needed), the
  summary line (`.references-summary`), then the rows. It asks Semantic Scholar (and OpenAlex, when on) only once the
  tab has been opened, like Similar — and opening it for the first time also queues the fetch (D78): a paper that has
  never been fetched goes straight to the `fetching` state, no button to click.
- **Rows** (`.reference-row`, in a `.reference-list`): reuses `CandidateList`'s row shape — title (two lines, full
  text in `title`), byline · year · citations, a **Cited by N of your papers** outline badge once 2 or more of the
  reader's own papers cite it (never at 0 or 1: the paper being read always "cites" its own references, so 1 means
  no co-citation yet); in **Citing**, where the count is the library papers a citing work cites, the badge reads
  **Cites N of your papers**. Then the same secondary "PDF" / outline "No free PDF" badge as Find papers. Actions:
  primary **Import** (`Plus`; "Importing…" with a spinning `LoaderCircle`, disabled while it runs), or an outline
  **In library** link to the reader once it is; a ghost **Open page** link (`ExternalLink`, new tab) whenever the
  reference has an identifier to link to (`pageLink`, reused from Find papers), shown alongside either action —
  independent of it, exactly as Find papers shows Open page beside Add. A failed import shows an `ErrorAlert` under
  its row, same as Find papers.
- **States:** `none` and `fetching` both show the same `role="status"` "Fetching references…" line over three
  `animate-pulse` skeleton rows (plain divs — no new dependency, no bespoke skeleton component): opening the tab on a
  never-fetched paper queues the fetch immediately, so there is nothing to click while it queues. A failed first
  fetch request (the one that queues it) shows its error in an `ErrorAlert` with outline **Try again** in place of
  the status line and skeletons, since nothing is fetching. `failed` → the stored error in an `ErrorAlert` with
  outline **Try again** (queues another fetch; distinct label from the query-level `LoadError`'s "Retry", which
  covers a transport/500 failure instead); a fetch still `fetching` after 10 minutes (the worker lost it) is listed
  as `failed` with "Fetching references failed. Try again." `ready` with no rows → "This paper's sources list no
  references."
- **Refresh:** once `ready`, a small ghost **Refresh** button (`RefreshCw`, disabled while its own fetch runs) sits
  beside the summary line (`ml-auto` in the same flex row, so it stays put whether or not a summary is shown). A
  failed refresh request shows its error in an ErrorAlert.
- **Summary line:** `{refs} cited by 3+ of your papers, {pdfs} have PDFs` in **Cited**, and `{refs} cite 3+ of your
  papers, {pdfs} have PDFs` in **Citing**, built by `referencesMeta.ts`'s `summaryLine`. Either half drops when its
  count is zero; the whole line is left out when both are.
- The switch keeps whichever direction the reader was viewing; both directions share one fetch state (the worker
  fills `cites` and `cited_by` together), so switching mid-fetch or mid-failure shows the same state either way.

**The References page** (`#/references`, D121, D166): the tab's own ranking without its per-paper filter, in
`AppShell` like every other top-level view (see Shell) — no drill-down, so no `back`; a **Workspace** `Select` in the
toolbar's actions (`w-56`: **Whole library** first, then the workspaces by name); the coverage line
(`.references-coverage`, `aria-live="polite"`), a bounded, scrolling **Not looked up yet** list
(`.unfetched-papers`/`.unfetched-paper`, each with its own **Fetch** or **Try again**), then **To read**, **Cited by
several of your papers** and **Citing several of your papers** (D177), each `ReferenceRow`s with a per-row **To
read** toggle (`Bookmark`/`BookmarkCheck`, `aria-pressed`, never colour alone). A workspace no longer in the list
gets an alert and a way back to the whole library; the listing itself is never asked for in that case.

## Citation card

Patterns from ui-ux-pro-max (2026-09-18, `--domain ux`): `"hover card popover preview"` gave *Hover vs Tap* (High:
never rely on hover alone for an important action → every citation is also a focusable button, and a click jumps) and
*Hover States* (a pointer cursor over what is clickable); `"keyboard focus popover escape"` gave *Focus States* and
*Keyboard Navigation* (High: visible rings, tab order in document order); `"back to previous position after jump"`
gave *Back Button* (High: never break the browser's Back → the jump adds no history entry, and the pill is the way
back); `"tooltip link preview accessibility"` gave *Alt Text* and *ARIA Labels* (the first page is a named image,
every button has a name).
- **Which citations:** every numbered citation the PDF itself links (`[51]`). A link counts when its destination has a
  line starting `[N]` from one label-height above to 2.5 below the destination point, in the destination's column.
  Figure, table, section, footnote and "N pages" links stay inert. Author-year citations, citations the PDF doesn't
  link, and `N.` list labels get nothing yet.
- **Waiting:** the whole document is read once per open, in memory only (`readCitations`), when the browser is next
  idle after the paper opens (`requestIdleCallback` with a 1 s timeout; a 300 ms `setTimeout` where it's missing), so it
  never competes with page 1's first paint for the one PDF.js worker (see Waiting). Until it is done, links stay inert
  (15 ms on the E2E fixture, 73–139 ms on the owner's 12–43-page papers). The paper's `cites` listing is fetched as
  soon as the pass finds a citation, so the first hover doesn't wait. It is a read only, shared with the References
  tab's cache. Matching runs only for the open card.
- **Surface and motion:** the note hover card's. `w-80`, strong glass (`bg-glass-strong border border-glass-border
  rounded-xl p-3 shadow-lg backdrop-blur-lg backdrop-saturate-150`), `text-sm`, `popIn` from `origin-top-left`, 4 pt
  below the link and aligned with it (no flip near the page bottom), closing 300 ms after the pointer leaves both.
  There is one card at a time: a citation inside a highlight wins it, and while a note in the card is being edited a
  citation never takes it. The pages section shows a pointer cursor over a citation. The text layer's own text cursor
  comes from PDF.js's unlayered stylesheet, so it takes `[&_.textLayer_span]:cursor-pointer!`.
- **States:** the card is a `section` named `Reference {N}`, and its first line is always `Reference {N}`
  (`text-xs text-muted-foreground tabular-nums`). A card never shows both the details and the raw entry.
  - **In library:** the cited paper's first page (`FirstPage`, a `6rem` column), then the title (`font-heading
    font-semibold line-clamp-3`, full title in `title`), `byline · citations` (muted), and the co-citation badge. Primary
    **Open in PaperLab** link, ghost **Open page**.
  - **Free PDF:** the title, byline and a secondary **PDF** badge. Primary **Add to library** (`Plus`; **Adding…** with
    a spinning `LoaderCircle`, `aria-disabled` rather than the native `disabled` while it runs, so the button stays
    focusable and keeps its name for a screen reader), ghost **Open page**. A failed add shows its `ErrorAlert` in the
    card. Success turns the card into In library through the shared cache and moves focus onto the new **Open in
    PaperLab** link.
  - **Details only:** the title, byline and an outline **No free PDF**; ghost **Open page**.
  - **Unmatched:** `From this paper's reference list`, then the entry as the PDF prints it (`max-h-40 overflow-auto
    wrap-anywhere`), then one line:
    - `This paper's references haven't been looked up.` or `Looking up this paper's references failed.`, both with a
      ghost **Open References**, which opens the References tab (the card itself never looks anything up; the tab
      fetches on open);
    - `Looking up this paper's references…` (`role="status"`), and the card turns into a matched state by itself;
    - `Couldn't check your library for it.` when the listing request itself failed.

    Ghost **Open page** when the entry prints a DOI.
  - **Unreadable** (over 12 lines or 1,200 characters): `This entry couldn't be read from the PDF. Click the citation
    to see it in the list.`
  - `Loading…` (`delayedIn`) until the listing settles.
- **Click and keyboard:** a click on a citation jumps to its entry through `flashChunk`, the reader's one scroll path.
  Each citation is also a transparent `<button class="citation-link">` over its link, in the page overlay, named
  `Reference {N}`, with `aria-expanded` (always `true` or `false`) and `aria-controls` while its card is open. Its
  focus ring is `focus-visible:outline-2 outline-on-page-ring`, a token fixed to the light theme's `primary` so it
  keeps 3:1 contrast on the always-white page in dark theme too. Focus opens the card, which follows the button in the
  DOM, so Tab reaches the card's actions and then the next citation. Escape closes the card and puts focus back on the
  button. Enter or Space jumps. Keyboard focus on a citation or in its card keeps its card open; pointing at another
  citation or at a highlight still replaces it. A **Skip to side panel** button, hidden until focused (`sr-only
  focus:not-sr-only`; a button, not an `<a href="#…">`, since the reader's routing reads the URL hash), is the first
  tab stop after the toolbar, so a keyboard user never has to walk through every citation on the page to reach it.
- **Back to page N:** after a jump, a strong-glass pill **Back to page {N}** (`Undo2`, `rounded-full`, `popIn` from
  `origin-bottom`) sits sticky at the bottom centre of the pages column, with no height of its own. Choosing it scrolls
  smoothly back to the exact spot and hides it. A later jump replaces the spot, and scrolling back by hand to within
  half a screen of it hides the pill too. Changing the zoom (`forScale`) also hides it, since a spot's `scrollTop` only
  means the same place at the scale it was saved — the pill comes back once the zoom returns to that scale, still at
  the same saved spot. After a keyboard jump focus moves to the pill once, the first time it appears for that spot; if
  the pill then disappears while it still holds focus (scrolled back by hand, or zoomed away and back), focus returns
  to the citation button that jumped, the same one Back returns focus to.
- **Stable test hooks:** `.citation-link`, `.citation-card`, `data-citation-id` on each citation's wrapper, the
  "Reference N" button and region names, "Open References", "Add to library", "Open in PaperLab", "Open page", "Back to
  page N", "Skip to side panel", and the fixture `e2e/fixtures/citation-paper.pdf` (regenerated by
  `e2e/fixtures/make_citation_paper.py`).

## Connect Claude

Patterns from ui-ux-pro-max (2026-09-17): `search.py "submit button loading state disabled" --domain ux` (loading, then
success or error, High); `"success feedback confirmation message after action"` (a brief success message, Medium);
`"input placeholder label helper text"` (a visible label, never only a placeholder, High); `"long text overflow code
horizontal scroll"` (wide content scrolls inside its own box, High); `--stack shadcn "tabs code block"` (shadcn `Tabs`
with a set value). The onboarding, copy-button and OS-tab queries returned nothing specific.
- **Page (`#/connect-claude`):** the shell with the h1 "Connect Claude" and a `max-w-5xl` column (wider than
  Settings': its config blocks are code, not prose), then `section`s labelled by their h2, in order: What Claude can do, What Claude receives, Your
  system, PaperLab folder, Claude Desktop, Claude Code, Check PaperLab's side, If it doesn't work. Body copy is
  `text-sm`; notes and help are `text-muted-foreground`.
- **Your system:** a shadcn `Tabs` whose `TabsList` is labelled "Your system": macOS, Windows, Windows + WSL, Linux.
  Preselected from `navigator.userAgentData.platform` or `navigator.platform` (`detectOs`); never guesses WSL. The tabs
  switch what the sections below show, so there are no `TabsContent` panels (as in References' Cited / Citing).
- **PaperLab folder:** an `Input` (`font-mono`, no spellcheck) named by its section heading (`aria-labelledby`), prefilled
  from `GET /api/mcp/setup`. While blank: `text-xs` muted help "Paste the full path of your PaperLab folder." (Windows adds
  "For example C:\Users\you\PaperLab."), and Claude Desktop and Claude Code say "The config appears here once the
  PaperLab folder is filled in." / "The command appears here once …". A failed load shows `LoadError` with Retry.
- **Code blocks:** a `pre` on `bg-muted`, `rounded-lg p-3 pr-24 font-mono text-xs leading-relaxed overflow-x-auto`, with
  an outline `sm` "Copy" button (`Copy` icon) at its top right that reads "Copied" (`Check` icon) for 2 s. A refused copy
  shows the reader's message in an `ErrorAlert` under the block. Inline paths and commands are `code` with
  `rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]`.
- **Claude Desktop:** "Edit Claude Desktop's config file:", then three numbered steps. Step 1 names the file
  (`configFileHint`) except on Linux, where the hint is the whole step. The config block follows; Linux adds a muted
  line that Claude Desktop on Linux is a beta for Ubuntu 22.04+ and Debian 12+.
- **Check PaperLab's side:** a muted line that this checks PaperLab, not Claude's config; "Check the server" is the
  view's one primary button ("Checking…" and disabled while it runs). Success is a `role="status"` line with a
  `CircleCheck` in `text-primary`; a failure is an `ErrorAlert` with the server's `detail`.
- **Entry points:** a "Connect Claude" rail item (`Plug`), pinned at the bottom above Settings; and
  Settings' last section, "Connect Claude", with one muted sentence and an outline "Open Connect Claude" link (`Plug`).

## Desktop app

- **Settings → Desktop app:** only inside the desktop app. `useDesktop()` is null in a browser, so the section renders
  nothing there. A `section` labelled by its h2 "Desktop app", after Search and before Connect Claude. Each setting is
  a row:
  - on the left, the `Label` and a muted `text-sm` line;
  - on the right, a shadcn `Switch`, its `id` tied to the label, disabled until the app answers;
  - a refused change flips back and shows a destructive `Alert` under its line.
  - The two rows: "Keep PaperLab running when the window is closed" ("Claude Desktop can use your library and uploads
    keep processing while it runs."), and "Check for updates on launch" ("Each time it opens, PaperLab asks GitHub
    whether a newer version is out.").
- **Connect Claude, in the app:** the "If it doesn't work" line reads "Keep the PaperLab app open (or turn on Keep
  running in Settings)." instead of the `docker compose up -d` command.
- **The startup page** (`desktop/src/startup.html`, before PaperLab answers) carries these tokens' values inline, light
  and dark:
  - a `font-heading`-style h1 with a spinner while busy;
  - muted body lines;
  - the last error line in a `bg-muted` monospace box;
  - link buttons, the first one primary.
- **App icon** (`desktop/build/icon.png`, 1024 px, `npm run icons` in `desktop/`): the favicon on a `primary` (#2563eb)
  rounded square, on the macOS grid (an 824 px plate, 100 px margin, 185 px corners). electron-builder makes the
  macOS `.icns` and the Windows `.ico` from it. The menu-bar tray uses black template images of the page instead.
- **Test hooks:** the region "Desktop app"; the switches by their labels; the startup page's `h1` and `#detail`.

## First-run setup

- **Page (`#/setup`):** opened once on start while `GET /api/setup` says not done (`useOpenSetupOnStart`). One of the
  two views that draw no app shell (see Shell): there is nothing to navigate to yet. A centred `max-w-3xl` column, the
  h1 "Set up PaperLab", a muted line "Choose the models PaperLab uses. Nothing downloads
  until you pick it.", then the steps "1. Chat" and "2. Search" as a small `ol` (current step `aria-current="step"`,
  `font-medium text-foreground`).
- **Each step** is a `section` labelled by its h2 ("Chat", "Search"), ending with its own primary Continue (or
  Finish), disabled while the step's download runs, and a ghost Skip. The page ends with a ghost "Skip setup" and the
  muted line "You can read, highlight and take notes now. Set up chat and search any time in Settings." above a
  `border-glass-border` rule. Finish and Skip setup go to the library.
- **Chat:**
  - "Ollama on this computer": outline `sm` buttons "Use <model>" for installed models, and "Pull qwen3:4b · 2.5 GB" /
    "Pull qwen3:8b · 5.2 GB" (`Download` icon) with a muted `text-xs` note for those not installed;
  - the pull's `Progress` named "Pulling <model>" with its status line;
  - no Ollama: a line, the Linux note, and "Get Ollama" (`ExternalLink`) and "Retry" (`RefreshCw`);
  - "Use a cloud model" (`Cloud`) opens Settings' connection dialog, then Add model;
  - the pick becomes chat's default: a `role="status"` line "Chat uses <model>." (`.setup-chat-choice`).
- **Search:** the built-in search model or Skip. A `text-sm font-medium` "Built-in", the muted `text-sm` line "The
  built-in search model stays on this computer.", then Settings → Search's own `DownloadSearchModel` with
  `alwaysShowStatus` (its status line, "Download search model · 548 MB", its progress bar), unchanged. Finish waits
  while it downloads; Skip leaves search for Settings → Search.
- **Test hooks:** h1 "Set up PaperLab"; regions "Chat" and "Search"; `.setup-chat-choice`; the Built-in line;
  `.search-model-status`; the buttons by name.

## Graph

Patterns from ui-ux-pro-max (2026-09-17): `search.py "graph canvas visualization with layer toggles" --domain ux`
returned nothing about graphs, only *Gesture Conflicts* (don't take the page's own gestures — the canvas takes wheel
and drag, the page does not pan); `"detail side panel"` and `"checkbox toggle filter"` returned nothing at all;
`"dialog form with searchable list"` gave *Submit Feedback* (High: loading, then success or error) and *Form Labels*
(High: a visible label, never a placeholder alone); `"keyboard navigation focus visible"` gave *Focus States* and
*Keyboard Navigation* (High); `"canvas accessibility screen reader"` gave *Screen Reader* and *Heading Hierarchy*.
That a canvas has no pattern here is why the canvas carries `aria-hidden` and the side panel is the real interface.
For the views (2026-09-18): `"tabs view switcher"` and `"timeline chart axis"` returned nothing; `"data table sticky
header accessible"` gave *Table Handling* and *Sticky Navigation* (Medium: scroll a wide table in its own box, and keep
sticky cells from covering content) and *ARIA Labels* (High); `"3d visualization webgl fallback"` gave *Asset Weight*
(Medium: lazy-load 3D).
- **Page (`#/graph`):** a `fills` view in the shell (see Shell): a three-column grid, `12rem` controls · views ·
  `17rem` panel, each column a `glass` card with a `border-glass-border` hairline. Narrower columns than a full-width
  page would take, because the rail already owns `14rem` and the canvas should get what's left. The title is "Graph"
  and the counts line is the status bar. The page waits for both the graph and the workspaces list before drawing; an
  error from either shows the load error with Retry.
- **Counts line:** `{n} papers, {m} links` (singulars at 1), with ` · Showing the first 2000 links.` appended when the
  payload is truncated. It counts the *visible* links, so unticking a layer changes it. It is the same in every view.
- **Views:** shadcn `Tabs` at the top of the middle column, labelled exactly **2D**, **3D**, **Matrix**, **Timeline**,
  **Rings** (tab list named "Graph view"; `activationMode="manual"`, so arrow keys move focus between them and Enter
  or Space activates the one focused — arrowing past 3D never downloads or starts it). Every view takes the same props
  (`ViewProps` in `viewModel.ts`); the page owns layers, workspace, focus, hops, the panel and the dialog, so a switch
  changes none of them. Radix renders only the chosen tab, so a view never picked loads nothing. The choice is
  remembered per browser (`localStorage` `paperlab.graph.view`, 2D when storage is empty, junk or blocked); the URL
  stays `#/graph`. The empty state replaces the whole column, tabs included. Each view's wrapper carries
  `data-view="2d|3d|matrix|timeline|rings"`, and the canvas views `data-ready` once their module has loaded. In every
  view a paper wears `nodeColor`, clicking it focuses it exactly as the panel does, and a focus fades what is outside
  `focusedIds(visible links, focus, hops)` to `FADED` (12%).
- **2D canvas:** `react-force-graph-2d`, loaded with a dynamic `import()` in `GraphCanvas.tsx` and nowhere else
  (94.53 kB, 31.04 kB gzipped, its own chunk — the same rule as Plotly). It carries `aria-hidden` and a visually hidden line beside
  it reads `{n} papers, {m} links. Use the papers list to explore connections.` Transparent background, so the glass
  card shows through. A node's radius runs 3–9 px with its share of the links (`sizedNodes`). Never hand force-graph a
  string label: float-tooltip sets a string as innerHTML, and titles come from PDFs and discovery sources. Every label
  — 2D, 3D and Rings, nodes and links — goes through `tooltipFor`, which sets text. A `manual` link is 2.5 px wide
  with its label drawn along it above 1× zoom; every other link is 1 px; `cites` and `manual` carry an arrow at the
  target end. Focus and hops only change the accessors, so they fade the graph without moving it; a layer toggle, a
  theme change, or a saved, renamed or removed link rebuilds it, and a rebuild starts every paper still on screen where
  it was, at rest (`carryPositions`), so the layout isn't thrown again. The dynamic import's failure state
  (`GraphLoadError`: an `ErrorAlert` and a "Reload" button) sits outside the `aria-hidden` wrapper, so a screen reader
  reaches what it can act on.
- **3D:** `react-force-graph-3d` (it brings three.js), imported dynamically in `Graph3DView.tsx` only, on first pick
  (1,315.63 kB, 345.21 kB gzipped, loaded only when 3D is picked). Free physics, `controlType="orbit"`: drag to orbit,
  scroll to zoom, click to focus. The camera fits the graph once per mount, when the layout first settles
  (`onEngineStop` → `zoomToFit`); a later rebuild never yanks a camera the owner has moved, and a view switch (Radix
  remounts the view) fits again on return. Same sizes, colours, fading, 2.5-wide `manual` links and arrows as 2D; a
  `manual` link's label is its hover label (`tooltipFor`), because text along a 3D link would need another
  dependency. Positions carry across rebuilds in `x`/`y`/`z`. `hasWebGL` accepts **WebGL 2 only** (three.js r163+
  creates WebGL 2 contexts only, and throws inside `WebGLRenderer`'s constructor when it gets none) and releases the
  probe context it opens (`loseContext`) before returning, so repeated view switching never walks toward the
  browser's cap on live WebGL contexts; before the canvas mounts the view asks it once per page load (cached module-
  level, reused after) and, without it, outside the `aria-hidden` box, it reads `3D needs WebGL, which this browser
  has turned off. The other views work without it.` A small error boundary
  (`CanvasBoundary`) around the canvas mount catches a start-up failure the probe can't foresee — a lost context, a
  driver crash, too many live contexts — and shows `3D couldn't start in this browser. The other views work without
  it.`, also outside `aria-hidden`; the rest of the page, tabs included, is untouched.
- **Matrix:** a plain `<table>` (not the shadcn `Table`, whose own overflow box would break `sticky`) captioned
  `Links between your papers`, inside one `overflow-auto` box; the header row and the title column are `sticky` on
  `bg-background`. At most 50 papers, the most connected first; over that a line above reads `Showing the 50 most
  connected papers.` Rows and columns: by first workspace (unfiled last), then link count, then title, so each project
  is a block on the diagonal. Row headers are buttons with the title (truncated, full title in `title`) that focus the
  paper; column headers are the title rotated. A linked cell is shaded by how many kinds join the pair (the k-th colour
  of `sequentialScale`) and carries its name as visually hidden text: `{row} and {column}: Citations, similar
  content`. The diagonal reads `—`. It is the one view a screen reader reads cell by cell, so it is not `aria-hidden`.
- **Timeline:** plain SVG over `timelineLayout` (pure, tested), `aria-hidden`, sized by `useBoxSize`. A `Select` "Time
  axis" in the controls, only while the Timeline is shown: **Year published** (default) — one tick per year from the
  first to the last, papers of a year stacked upwards by title, undated papers in a `Year unknown` lane at the right
  end with `Turn on OpenAlex in Settings to fill in missing years.` under the view — or **Date added**, from the first
  day a paper was added to the last, ticks by month (`en`, UTC), papers added the same day stacked, no unknown lane.
  Links are arcs above the axis, higher the further apart; `manual` arcs 2.5 wide with an arrow in the ink colour,
  `cites` arcs with a muted arrow. Dots and arcs carry a `<title>` (text children only). Axis and ticks use
  `CHART_INK[theme].grid` / `.muted`.
- **Rings:** the 2D canvas with every paper pinned (`fx`/`fy`, no simulation, no dragging) to the ring of its hop
  distance from the centre: the focused paper, or with nothing focused the most connected one, with the line `Centred
  on the most connected paper. Choose a paper to centre on it.` above the canvas. Rings 1–3, then an outer ring for the
  further and the unconnected; papers spread evenly by angle from the top, clockwise, by first workspace then title.
  **Links out** shows whenever Rings is, and rings beyond it fade. Faint circles in `CHART_INK[theme].grid` mark the
  rings, which fill the shorter side of the box.
- **Colours:** `SERIES_COLORS` from `features/charts/palette.ts` through `useChartTheme()` — the same palette the
  charts use, already checked for colour-blind readers on both surfaces. A paper wears its **first** workspace's
  colour; workspaces take colours alphabetically from the whole workspaces list (so neither the Workspace filter nor a
  paper joining one moves a colour); a paper in no workspace wears `CHART_INK[theme].muted`. Past the sixth workspace
  the palette cycles. The legend (`legendEntries`) lists the workspaces colouring a paper on screen, then **No
  workspace** in exactly the node's own colour.
- **Controls:** a `Checkbox` per link kind with its count, labelled exactly `Citations`, `Same workspace`, `Noted
  together`, `Same author`, `Same topic`, `Similar content`, `Your links`; **Citations** and **Similar content** are
  ticked on load, and drawing a link ticks **Your links**. Then a `Select` "Workspace" (**Whole library** first), a
  `Select` "Links out" (1–3, while a paper is focused or Rings is shown), a `Select` "Time axis" (Timeline only), and
  the colour legend.
- **Panel:** it always lists the papers — an h2 "Papers" over buttons (`.graph-paper`), sorted by link count then
  title, each with its count — so a keyboard user can move from paper to paper; that list takes what's left of the
  column (`flex-1 basis-0`), never below a few rows (`min-h-32`). With one focused, a "Connected papers" section sits
  above that list, capped at 60% of the panel (`max-h-[60%]`, its inner list scrolling within that) so a long Papers
  list can never starve it: the h2, the paper's title under it, a ghost "Clear focus", the outline "Link to
  another paper…" button, then an h3 per kind (plain blocks, not landmarks) over rows (`.graph-connection`) linking to
  the reader. A row's muted note says which way it points: `this paper cites it` / `it cites this paper`, `your link
  to it` / `your link from it` followed by the owner's label (`your link to it: builds on`). With **Links out** above
  1, sections headed `2 links away` / `3 links away` follow, as buttons (`.graph-away`) that focus the paper. A **Your
  links** row also gets ghost icon buttons "Edit label for {title}" and "Remove link to {title}"; removal asks with
  `window.confirm` first. Focus follows the action: choosing a paper moves it to the "Connected papers" heading
  (`tabIndex={-1}`), "Clear focus" returns it to that paper's button, a confirmed removal moves it to the heading, and
  when the focused paper leaves the graph (a workspace switch landing without it) and keyboard focus has fallen to
  `<body>`, it moves to the "Papers" heading (`tabIndex={-1}`). Both custom rows carry the app's focus ring
  (`outline-none focus-visible:ring-3 focus-visible:ring-ring/50`). Switching workspace keeps the page up while the
  new graph loads (`keepPreviousData`).
- **Link dialog:** `Dialog` on `bg-glass-strong`, a `Command` list under the visible caption **Paper to link to**
  (searchable, the focused paper left out; once one is chosen a `role="status"` line reads `Linking to "{title}".`,
  because cmdk's highlight follows the pointer and is not the choice) and an `Input` labelled **Label** with the
  placeholder `builds on`, capped at 80 characters. cmdk overwrites any `id` passed to `CommandInput`, so the caption
  is plain text and the input is named by `Command label=` (which fills cmdk's own hidden `<label>`) plus a matching
  `aria-label`; the **Label** field keeps a real `<Label htmlFor>`, because it wraps a real `<input>`. Both rules are
  checked before the request (`labelError`), and the server's refusal lands in an `ErrorAlert` inside the dialog. A
  failed save clears when the dialog closes; a failed removal, which has no dialog, shows above the panel until the
  focused paper or the workspace changes. The submit reads "Saving…" and disables while it runs.
- **Empty state:** `No links yet. Import references, add papers to a workspace, or turn on OpenAlex to fill this in.`
- **Stable test hooks:** `.graph-paper`, `.graph-connection`, `.graph-away`, `data-paper-id` on all three, the
  "Graph" rail item, the "Graph view" tab list and its five tabs, `data-view` and `data-ready` on
  each view, the "Workspace", "Links out" and "Time axis" selects, the checkbox names above, the "Links between your
  papers" table, the "Connected papers" region, the "Papers" heading, "Clear focus", "Link to another paper…", "Paper
  to link to", "Label", "Save link", "Edit label for …" and "Remove link to …".

## Reading lenses

From ui-ux-pro-max (`search.py "…" --domain ux`, 2026-09-19): *Focus States* (High) and *Truncation* (Medium) for "dim
unfocused content reading focus mode"; *Active State* (Medium) and *Smooth Scroll* (High) for "previous next section
navigation counter"; *Disclaimer* (High) and *Feedback Loop* (Low) for "AI generated summary card label";
"overflowing tabs narrow panel" returned nothing.

- **Lens picker:** **Show sections ▸** in the reader's Tools menu (radio items). While a lens other than Full paper is on,
  the toolbar shows a `w-48` `sm` shadcn `Select` named "Show sections" (a "Show:" prefix before the value), both
  listing the API's lenses in its order (Full paper, Key ideas, Critical check, How they did it, Related work). The
  reader always opens on Full paper; the pick isn't remembered.
- **Steps:** when the lens isn't Full paper and has sections, ghost icon buttons "Previous lens section" /
  "Next lens section" (`ChevronLeft` / `ChevronRight`) around `.lens-step` (`n/N`, `tabular-nums`,
  `aria-live="polite"`). A run is a stretch of consecutive lens passages. Picking a lens goes to its first run; a step
  flashes the run's first passage through the reader's one smooth scroll path (`.chunk-flash`). The end buttons
  disable.
- **Fading:** `.lens-fade` rects over every passage outside the lens, `bg-white/65` (the page's own white, so both
  themes), drawn under the highlights so the reader's marks stay clear. Headings and figures are no passage's rect,
  so they stay readable as signposts.
- **Section by section:** in First pass's fold (was the Lens tab until #298). For a paper without a PDF the `section` holds only a muted `.lens-notice`, "Lenses read a paper's sections. Attach its PDF to use them." Otherwise a `section` "Section by section": the lens label (`h2`, `font-heading`), a muted
  `.lens-notice` line when the lens is empty, shows the start and end of the paper, or (Critical check) has no
  limitations section, then the `ul` "Sections". Each `li.lens-section[data-role]` is a `button.lens-jump` (the
  heading, truncated with the full text in `title`, or "Before the first heading"; an outline `.role-chip`; `.role-fixed`
  "you" once the reader has fixed it; "p. N"; a `line-clamp-2` preview) that flashes the section's first passage, and a
  ghost `Ellipsis` button "Section actions for <heading>" opening a `DropdownMenu`: label "Change role", then a radio
  group of "Automatic" and the ten roles. Text before the first heading has no menu (it has no heading to fix). A failed
  fix shows an `ErrorAlert` above the list.
- **Brief card:** in Section by section for any lens but Full paper, unless the lens is empty. A `section` "<lens> brief",
  `.brief-card`. Before a brief: a muted line "An AI summary of this lens, with citations to its passages." and a
  primary `sm` "Generate brief" (`Sparkles`). While writing and once saved: the opaque `bg-provenance-llm-surface`
  (never glass), a `ProvenanceBadge` "AI", `.brief-meta` "<model> · <date>", then `.brief-text` rendered as chat
  answers are (markdown; `.brief-cite` buttons flash their passage). `.brief-partial` "Based on part of this lens" when
  the lens didn't fit; `.brief-stale` "Out of date: sections changed" with an outline `xs` "Regenerate" after a role fix
  or a re-ingest changed the lens. A failure shows a destructive `Alert` with Retry when it can be retried. A brief
  has no Save as note.
- **Stable hooks and names:** `.lens-fade`, `.lens-step`, `.lens-panel`, `.lens-notice`, `li.lens-section[data-role]`, `button.lens-jump`, `.role-chip`, `.role-fixed`, `.brief-card`, `.brief-meta`, `.brief-text`, `.brief-cite`, `.brief-partial`, `.brief-stale`; the tab and aside "Lens", "Sections", "Section actions for <heading>", "Change role", "Automatic", "Previous lens section", "Next lens section", "Generate brief", "Regenerate".

## Writing studio columns

Order: Sections | Source (the flexible column) | PDF. Each column is a `region` (F6 / Shift+F6 cycle focus between them) with a
collapse button; a collapsed column leaves a thin rail with an "Expand {name}" button and its name set vertically.
Sections and PDF resize from the edge facing the editor (`separator` "Resize {name}"; the sections handle is on its right
edge). Section rows read number, title, word count and a status dot; the dot is never alone: a screen-reader label
("Empty", "Error", "To do", "OK") travels with it and its `title` says the same. The PDF edit box (double-click a word)
is a `dialog` anchored under the word and clamped inside the pane; Enter saves, Escape cancels and returns focus to the
PDF pages, errors show inline in the box, and text LaTeX generated gets only "Open in source". The ui-ux-pro-max search
(multi-pane / breadcrumb / inline edit) returned only the generic progress and inline-validation rules, nothing new.

## Paper deck

The studio's fourth column, "Papers": the workspace's papers as a 3D deck of cards, one open as a book.

- **Cards:** title, author and year, small badges for notes (N), highlights (H), AI notes (A) and "cited". The deck is a
  `group` with `aria-roledescription="paper deck"` and a polite live region ("Lewis 2020, 2 notes, 1 highlight, paper 2 of
  5"). Only about 7 cards around the current one are in the DOM. Flip is transform/opacity only (~500 ms ease-out).
- **Keys (deck):** left/right flip, Home/End, a letter jumps to a title, Enter opens. A search box sits above it.
- **Book:** the open paper's items are pages; each has a tab on the right edge. Yellow = your notes and highlights, purple
  = AI notes, and each tab also carries a letter (N, H, A) and the page, so colour is never the only signal. Up/down (or
  left/right) move between items, **i** inserts, **o** opens the reader at that note, Esc closes.
- **Insert:** paper -> `\citep{key}`; highlight -> the quote in ``quotes'' plus `\citep[p.~N]{key}`; your note -> its text
  plus `\citep`; an AI note -> comment lines only ("% AI note (not your text): ..."), never prose. Every insert pins the
  key so it is in the bibliography, goes to the open file's last cursor position, and returns focus to the editor.
- **Other ways in:** `\cite{` completion lists the workspace's papers; dragging a card or a book item into the source
  inserts the same text; Mod+Alt+K on a `\cite{key}` opens that paper; Cmd/Ctrl+K "Jump to..." finds sections, labels and papers.
- **Hands:** a small "Hands" toggle, off until pressed (it turns the camera on); help copy "The camera picture stays on
  this computer." It acts only while the pointer or focus is in the column and never within 2 s of a keystroke, and a
  gesture never inserts or edits text.
- **Motion and reduced motion:** the page turn is a ~850 ms leaf (lift, bend, shading, cast shadow) that follows reading
  order; a new turn finishes the running one at once. With the OS set to reduce motion the deck and the book cut plainly:
  no leaf element is created. The ui-ux-pro-max search (carousel / cover flow / keyboard / reduced motion) returned only the
  generic reduced-motion and keyboard-navigation rules, nothing new.
- **Narrow studios:** when the studio can't fit every column at its width plus a 420 px editor, the PDF and the deck
  share the third column as two tabs (← → move between them). The studio's own width decides, not the window's.
- **Test hooks:** `data-deck-card`, `data-book-tab`, `aria-roledescription` "paper deck" / "paper book", a turning leaf's
  faces carry `data-shade`.

## Deck view of the library

The library and a workspace's Papers tab can show their papers as the studio's deck instead of the list.

- **Place:** the switch, and in a workspace the tag filter on small screens, sit at the end of the search row
  (`PaperList`'s `controls`) and wrap under it when the column is narrow.
- **Switch:** a "Show papers as" group of toggle buttons, List and Deck (`aria-pressed`), then an outline **Sort papers (N)**
  button (`data-view-switch="triage"`, N = ready papers still undecided) that opens the triage desk. List is the
  default; the choice is remembered per page and browser (`paperlab-library-view`, `paperlab-workspace-papers-view`).
- **Same papers, same order:** the deck shows exactly what the list shows (its search, sort and the workspace tag filter),
  so the list's toolbar is the only search. Switching back keeps the search text, sort, tags and selection.
- **Read only:** no insert actions, no checkboxes, no row actions menu and no "Remove from workspace" in the deck. An open
  paper shows its notes and highlights (yellow H/N, purple A) and `o` or "Open in reader" opens the reader in a new tab
  at that note, or at the paper. Keys, motion, live region and Hands are the studio deck's (Hands off until asked; no
  typing pause here).
- **Counts:** one counts request covers the visible papers; only about seven cards are in the DOM.

## Triage desk

A third view, opened by **Sort papers (N)** beside List and Deck (never restored on reload), for sorting a
stack of papers one card at a time. It takes the list's filtered papers; changing the list's search, filter or tags
re-freezes the stack from the new list. The only reading state is `papers.triage` / `reading_pass`; the desk keeps just
its frozen id list and the session's counters. Papers still being read in wait outside the stack ("N papers are still
being read in").

- **Layout, by the desk's own width** (`data-layout`): `wide` at 1100 px and up (the card on a dotted desk with four
  glass targets around it, and the PDF column to its right at 52 %); `tabs` from 700 to 1099 px (targets in the corners,
  a Paper | PDF tablist, both panels stay mounted so the PDF keeps its page); `single` under 700 px (one column: the card
  and the controls, no targets, no drag, buttons at least 44 px tall without key hints, "Open PDF" opens a full-screen
  sheet). Three zones: bar (source, "N left of M", order, "Include decided papers", Start over, Exit), stage, controls.
- **Piles, keys, labels:** Read closely (→ or 1), Skim (↓ or 2), Later (↑ or 3), Not relevant (← or 4), Skip (Space or
  5). The desk says "Not relevant"; the history keeps "Dropped". Targets and the five buttons show icon, word and count;
  never colour alone. **Accent rule:** no new colour set. The hot target (drag, held key, or Not relevant while its reason
  is asked) takes `primary` (border, text, ring) on the glass chip.
- **Paper island:** the card, its edges behind it and the departing clone are `.paper-surface` (`--paper`, #fbf8f0, the same in both themes)
  is a light island: `.paper-surface` re-declares every colour token to its light value and sets `color-scheme: light`,
  with a fixed border `#e6dfcc`, so the paper reads the same in dark theme; the desk around it is `bg-muted` with a dot pattern. Everything else stays on tokens and `glass`.
- **Card:** title, byline, source badges, the abstract in full (a focusable scroller, `aria-label="Abstract"`), the
  conclusion with "Show in PDF (p. N)", and a retraction banner when needed. A paper with no PDF says "No PDF for this
  paper" and offers the PDF actions; a decided paper (Include decided) shows its chip and last change.
- **Stamp and held key:** while a pile key is held (or a drag is over a pile) a `primary`-bordered stamp with the pile's
  word sits on the card (`data-triage-stamp`, `aria-hidden`); it is cleared on key up, window blur and commit.
- **Not relevant asks why:** key 4 or the button shows a numbered chip row (off-topic, wrong method, low quality,
  duplicate, already known, other) and sends nothing until a chip commits; "other" opens a one-line note (Enter commits).
  Chip keys 1 to 6 act only while the chips are shown, and the other pile keys sleep; Esc cancels the chips first.
- **Five Cs:** a collapsed "First pass: five Cs" group at the foot of the card, plain checkboxes and never a gate. C opens or
  closes it (Esc closes it too, after the chips, the help and a scroller, before leaving the desk). While it is open 1 to 5
  tick and arrows and Space still decide; closed, 1 to 5 are piles. A collapsed group with ticks shows "(N of 5)". Ticks stay
  in memory for the session: the next card starts clear, an undo or a failed save brings a card back with its ticks, and
  Review the skipped and Start over clear them. The decision sends `fivecs` as a bitmask in the order of the list; a card
  whose group was never opened sends none, so "never looked" differs from "looked, ticked none" (0).
- **Optional reasons:** after Read closely, Skim or Later the card moves on at once and a chip row ("Why Skim? Optional") sits
  below the controls, so nothing moves under the mouse. It lasts 4 s (paused while a pointer or focus is on it) or until the
  next decision, an undo or a failed save, and it stays over the done screen for the last card. A click or 7, 8, 9 adds the
  reason to that decision's event; the write queues behind the decision. **1 to 5 always decide the next paper while this row
  is up**, so reading fast can never tag the last paper by mistake. "Reason added" is said only once the write has landed. A failed add is a plain alert with no
  Retry and the decision stands. A chip pressed on a decision whose save then fails is held: the alert says it wasn't saved, and
  Retry sends it after the decision. An undo or a failed save ends the row for good; it never comes back.
- **Keymap and focus:** one native `keydown` listener on the desk root. Pile keys and A fire only outside buttons,
  fields, the abstract and the PDF column; there only Esc, P, F6, ? and U are the desk's (the PDF column keeps its own
  keys: arrows scroll, `[` `]` turn pages, + - 0 zoom). P toggles the PDF (column, tab or sheet); U or Ctrl/Cmd Z undoes;
  ? lists the keys; F6 cycles card, PDF and controls; Esc leaves the desk after the chips and the help. **Focus rule:**
  after every decision, undo or button press focus returns to the desk root (`aria-roledescription="triage desk"`,
  `tabIndex=0`), and when the focused element is removed from inside the desk focus goes back to the root, so the keys keep
  working.
- **Motion:** a decided card leaves as a clone that animates `transform` and `opacity` only for 220 ms while the next card
  is already live; the stamp fades in over 150 ms; a snap-back after a short drag is 200 ms. Under
  `prefers-reduced-motion` there is no departing element, no edges, no tilt, no stamp animation and no snap transition:
  the same decisions, instantly.
- **Drag:** pointer down on the card (not on buttons, links, fields or the abstract), move 80 px or more along the
  dominant axis and release to decide; less snaps back and writes nothing; Esc cancels the drag only. Off in `single`.
- **Live region and alert:** an always-mounted polite `role=status` says each outcome ("Title. Skim. 3 of 10 done.",
  "Decision undone", "Pick a reason, 1 to 6"); a failed save shows a `role=alert` strip with Retry and the card comes
  back. Saves are ordered; an undo sent before its decision's event id exists waits for it.
- **Done, Start over, Review the skipped:** an emptied stack, or a reload of a finished session (nothing undecided left in the
  whole scope, read back from `GET /api/triage-summary`; a filter hiding the rest is the empty state), shows what the session did (per pile, time, PDF opened for N of M) and "Review the skipped (N)", "Show kept papers in the list", "Add N new papers", "Start over", Back and Undo.
  A skipped card goes to a skipped list, not back on the stack. Review the skipped and Start over are disabled with "Saving…
  try again in a moment" until every pending save has landed. The session id lives in `sessionStorage` and ends on
  Start over, on Exit and on leaving the Triage view.
- **PDF column and what "PDF opened" means:** a PDF paper opens with the column visible in `wide` (P hides it; the
  choice is kept in `paperlab-triage-pdf`); `tabs` and `single` show it only when asked. The document is fetched only while
  the column is mounted, and the next two papers' PDFs are prefetched. Each decision stores `card_ms`, `pdf_ms` and
  `pdf_opened`. `pdf_opened` is true only after an **interaction** in the PDF column while it is shown: a wheel, touch or
  key scroll (a scroll counts only when input came within 300 ms before it, so reflow and Show in PDF placement do not),
  a page change, a zoom, a text selection, or Show in PDF. Visibility alone never counts. Time runs only while the tab is
  visible and the window focused (`pdf_ms` only while the PDF is shown), and is capped at 30 minutes.
- **Test hooks:** `[aria-roledescription="triage desk"]` with `data-layout`; `[data-triage-card]`,
  `[data-triage-target=<pile>]`, `[data-triage-stamp]`, `[data-triage-departing=<pile>]`, `[data-triage-edge]`,
  `[data-reason-chip=<reason>]`, `[data-triage-region]` (F6 stops), `[data-triage-pdf]` (the column; `aria-label="PDF"`
  with the scroller `aria-label="PDF pages"`), `[data-desk-stage]`. End to end: `e2e/triage-desk.spec.ts`.

## Evidence in the deck

- **Find evidence:** Cmd/Ctrl+E in the editor, or a "Find evidence" button (and the same key) on the Papers column, for the
  selection or the sentence at the editor's last cursor. With no cursor yet: "Put the cursor in a sentence first."
- **Header:** a blue strip over the deck, "Evidence for: '...'", with Clear (Esc on the deck does the same). Messages sit
  in it: "Finding evidence...", "No passages found in this workspace's papers.", "Add a model in Settings to get verdicts",
  and "Couldn't load the verdicts." with Retry.
- **Cards and book:** papers with passages come first in rank order and carry a blue "E n" badge. An open paper shows its
  passages as blue E tabs in page order, ahead of its notes, each with the page and the text. Opening one in the reader
  lands on the passage.
- **Verdicts:** Supports, Partly supports, Doesn't support, Doesn't address, Can't tell, always marked AI, with the model's
  reason and quote. Checking happens one paper at a time; a card reads "Checking..." until its turn.
- **Inserting:** `i` or "Cite this paper" puts in `\citep{key}` only. Nothing the model wrote is ever inserted.

## Inserting results

The editor toolbar's **Insert** button (outline, small, with a chevron) opens a menu with "Table…" and "Chart…". Each opens a dialog; nothing is written until **Insert**.

- **Table…** has a "Saved dataset" tab (a searchable list) and a "Paste" tab (Excel, Sheets or CSV text; the first row is the header). Beside it: decimal places, best value (no bold, highest, lowest), caption and label. A "Table" tab previews the cells; a "LaTeX" tab shows the exact booktabs code.
- **Chart…** lists your saved charts. Bar, line and scatter go in as a pgfplots figure; every other type goes in as a 1950 px wide PNG (`figures/<name>.png`), and a muted note says why: "pgfplots can't draw this chart type, so it goes in as a picture." Trend lines are dropped from pgfplots, with a note. The primary button reads "Insert" or "Insert as a picture".
- The block is a `table` or `figure` with a caption and a unique `\label`, placed on lines of its own at the cursor; missing packages (`booktabs`, `pgfplots`, `graphicx`) are added to the preamble in the same change.
- A picture is always drawn in the light theme on white, so it prints well whatever the app theme.
- If the main file changed under you, the insert is refused ("The main file changed. Open it and try again.") and nothing is written. Errors sit in an `Alert` in the dialog; the dialog closes on success and focus returns to the editor.

## The reviewer

A **Review** button (outline, small, chevron) sits in the editor toolbar. Its menu has "Check citations"; it is disabled with "Pick a workspace first" when the manuscript has no workspace, and while a check runs. A live run shows "Checking N of M…" with a Cancel button beside it. A selection is checked on its own (unchecked sentences included); with no selection the whole file is.

- **AI badge.** Everything the model judged carries a small `AI` chip (`provenance-llm` tokens), in the editor as `⟨AI⟩ <verdict>` after the sentence and in the panel beside the verdict. The model never appears unlabelled.
- **Tones, always with words.** A dotted underline in the editor and a left border in the panel: green for "Supports", amber for "Partly supports" and "Needs a citation", red for "Doesn't support", muted for "Doesn't address", "Can't tell", "Checking…" and "Couldn't check". Colour is never the only signal: the verdict text sits on every mark and row, and the underline is dotted, not just coloured. A sentence with several checks takes its worst tone.
- **The panel** ("Citation check", under the editor, collapsible, open state remembered) has groups: **Citations** (one row per sentence and cited paper: verdict, key, the sentence, the model's reason, and the quote with a "Page N" link that opens the reader in a new tab), **Claims with no citation** ("Needs a citation", with "Find papers" and "Not a claim"), and **Changed since checked** (sentences edited or gone since the check, each with "Check again"). Clicking a sentence selects it in the editor. A finished run that was cancelled, interrupted or failed says so in one plain line; "Add a model in Settings to run the reviewer." when no model is set; "Nothing to check — no sentences cite a paper." when empty.
- **Checking… and Couldn't check.** A queued or running row reads "Checking…" in muted tone. A row the model could not judge reads "Couldn't check" with a plain reason; an unknown reason is never blamed on the model.
- **Cite this.** "Find papers" asks for proposals (workspace and pinned papers only); each shows its key, page and quote with a "Cite this" button. A click checks the sentence is still in the text, pins the paper, then inserts `\citep{key}` before the sentence's final punctuation (one leading space if needed). A problem (sentence changed, paper not added) shows in a status line under the row and nothing is written.
- **Dismissals.** "Not a claim" collapses the row to "Dismissed · sentence" with "Restore". Dismissals are stored per manuscript, so they survive a reload.
- **Skipped sentences.** Beyond 30 uncited sentences the rest are not checked; the panel says "N more sentences weren't checked. Select them to check." ("1 more sentence wasn't checked. Select it to check.")
- **Cited but not found.** Under the PDF, a list of keys that match no paper in the library or the .bib files (LaTeX prints [?]), each with `file:line`; clicking one jumps the editor there. It shows 20, then "and N more".
- **The rule.** Nothing the model wrote is ever inserted. Reasons and quotes are shown to read, never copied into the text; the only thing a button writes is `\citep{key}`, on a click.

## Section review and diagrams

The Review menu's second item, **Review this section**, reviews the top-level `\section` under the cursor (no workspace needed; without one the notes are left out and the card says so). Insert's third item, **Diagram…**, draws a TikZ figure from the researcher's own words.

- **Role picker.** The dialog asks "Review “<title>” as:" with a select of the eight reviewable kinds, preset to PaperLab's guess. When it can't guess (an Acknowledgements heading), the select is empty, a muted line says "PaperLab couldn't tell what kind of section this is — choose one.", and **Review** stays disabled until one is chosen.
- **Remote confirm.** With a remote model, the start (section review, diagram and "Check citations" alike) is refused until the researcher answers "Your section/text will be sent to <host> and may cost money. Send it?"; focus sits on **Cancel**, so Enter never spends money.
- **The card** (in the panel, now titled "Review", under "Section review") shows the section title, the `AI` chip, "Reviewed as: <kind>" ("(you chose this)" when overridden), then groups with an icon and a word each: **Missing** (dashed circle, amber), **Unsupported** (triangle, red), **Supported** (check, green). Findings carry chips: `S<n> · <sentence start>` selects that sentence in the editor; `Note · <label>` opens the researcher's note in a new tab. A live review reads "Reviewing…" with Cancel; start and finish are announced in a polite live region.
- **Stale cards.** Once the section is edited (or gone) the card collapses into **Changed since reviewed**, greyed, with "Review again".
- **The diagram dialog** ("Draw a diagram") takes a description, then **Generate**. It shows the `AI` chip with "From your description: …", a spinner line while drawing, then a **Preview** tab (the compiled PDF) and a **LaTeX** tab (editable; "Update preview" recompiles, and Insert waits until it has). Labels not in the description are an amber warning; check or compile errors show in red, one per line, and disable **Insert**. Insert puts in one `figure` with the AI comment line, an empty `\caption{}` and a unique `fig:diagram-…` label, and adds `\usepackage{tikz}` and the `\usetikzlibrary` lines to the preamble once. Cancel or Esc drops the draft.
- **The rule.** The section reviewer never returns text to insert: chips only select or open. The only model-made markup that ever reaches the source is a diagram, on an explicit Insert click, marked by its AI comment, with the prose and caption left to the researcher.

## Exit tests

A reading pass ends with a test only the reader can take: a note of kind Five Cs, Summary or Reconstruction, which the model checks against the paper.

- **Kind.** A note shows a `.note-kind` badge (outline) beside its You / AI badge; the Notes tab's Kind filter and the composer's Kind select use the same words. Choosing Five Cs in an empty composer fills in its five headings; a figure note opens as an unfilled outline of three questions, anchored by `.highlight.figure` (outline only, no fill).
- **Check block.** `.check-result` sits on the AI provenance surface, with the sparkle mark and a tooltip naming model, prompt version and what was read. Each `.check-line[data-verdict]` is a word badge (Missing, Unsupported, Supported) with an icon, never colour alone, then the line with `.check-cite` chips that open the passage. `.check-dropped` says how many lines were left out; `.check-stale` says "Out of date: you changed this note after the check." and turns **Check again** primary.
- **Names.** "Kind", "New note on this paper", "Check against the paper", "Check again", "Note on figure", "Write it" and "Open".
- **The rule.** A check names gaps only: nothing in it can be saved, copied or inserted, and an AI note's button is disabled with "Only text you wrote can be checked. This note came from AI." A remote model asks first, with focus on Cancel.

## Pre-delivery check (from ui-ux-pro-max Quick Reference §1–§3)

Run through this before finishing any UI task, in **both** themes:
- [ ] Text contrast ≥ 4.5:1; focus rings visible when tabbing through every control.
- [ ] Every icon-only button has an `aria-label`; every field has a visible or `aria-label` label.
- [ ] Tab order follows the visual order; Escape closes menus and cancels the note draft.
- [ ] Errors appear in an `Alert` (`role="alert"`) near what failed, with a way to recover (Retry, dismiss).
- [ ] Buttons show a pointer cursor and a disabled state while their action runs.
- [ ] No layout shift when data loads; long titles truncate with the full text in `title`.
- [ ] No emoji as icons.
