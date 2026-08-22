# Organize PDF Pages — Design System

## Design Intent

Organize PDF Pages is a focused document workspace, not a generic SaaS dashboard.

The interface should feel like a digital editorial desk:
quiet, precise, tactile, and highly functional.

The PDF pages are the primary visual objects.
UI controls should support the pages rather than compete with them.

Keywords:
- editorial
- tactile
- quiet
- precise
- document-first
- contemporary

## Macrostructure

Desktop uses a single primary workspace.

Structure:
1. Minimal top navigation
2. Document identity header
3. Horizontal editing toolbar
4. Large page board
5. Sticky status bar

Do not use a permanent sidebar.

The page board must occupy the majority of the viewport.

## Typography

### Display
Instrument Serif — Google Fonts
Usage:
- Product title
- Major editorial headings
- Page-related editorial accents

### UI
Plus Jakarta Sans — Google Fonts
Weights:
- 400
- 500
- 700

Usage:
- Buttons
- Navigation
- Labels
- Body text

### Technical
IBM Plex Mono — Google Fonts
Weights:
- 400
- 500

Usage:
- Page numbers
- File metadata
- File size
- Status information
- Keyboard shortcuts

Rules:
- Display line-height around 0.9–1.0.
- Body line-height around 1.5–1.6.
- Technical metadata uses slightly increased letter spacing.

## Color System

Paper: #F5F2EA
Ink: #181715
Muted: #6B675F
Rule: #D8D2C7
Signal: #D85C3A
White: #FFFFFF

Muted was darkened from #77736B, which measured 4.22:1 on Paper and failed the
WCAG AA 4.5:1 minimum for body text. #6B675F measures 5.03:1 and stays visually
recessive.

Signal is reserved for:
- destructive actions
- active selection
- drag insertion indicator
- important state changes

Do not use gradients.

## Accessibility Floor

These are hard minimums, not preferences.

- Every interactive element shows a focus ring on `:focus-visible`: 2px Signal
  with a 2px offset. A single global rule provides it; only elements that need a
  different anchor (page cards, which ring the sheet rather than the card box)
  override it.
- Technical monospace metadata does not go below 10px. Uppercase mono with
  increased letter spacing is already low-legibility, so 8–9px is not usable
  even for secondary information.
- Text colours must clear 4.5:1 against their background.
- Touch targets are at least 32px. Where five actions cannot fit at that size,
  the set is reduced rather than the targets.

## Module Boundaries

Rendering, PDF work and DOM state live in `src/main.js`. Anything that is pure
logic is extracted into its own module so it can be unit-tested without a
browser:

- `src/pages.js` — page-array transforms and preview zoom maths: `makeSizeKey`,
  `makeThumbKey`, `clampZoom`, `computeFitScale`, `duplicateAt`, `insertAfter`,
  `pageFlags`.
- `src/blank.js` — blank-page detection thresholds.
- `src/files.js` — multi-file batch selection, load reporting and failure
  wording (`isPasswordError`, `loadFailureMessage`).
- `src/filename.js` — export name sanitising and suffix rules.

A helper belongs in a module the moment a design decision is encoded in it —
which badge wins, what the zoom bounds are, how a name is cleaned. Those are the
rules worth pinning with a test.

## Page Data Model

A page in `state.pages` is a reference, never pixels:

```
{ id, sourceIndex, rotation, sourceKey, sourceName, isBlank?, isSynthetic? }
```

- `sourceKey` selects the document: `null` means the originally opened file,
  otherwise it keys `state.extraDocuments` (appended PDFs) or
  `state.blankPages` (inserted blanks).
- `isSynthetic` marks a page the user inserted. It is backed by a generated
  single-page PDF so export and thumbnailing use exactly the same path as a real
  page — there is no second code path for blanks.
- `isBlank` marks a page the *scanner* judged empty. The two never show at once:
  an inserted page is blank by design, so the scanner's warning would be noise.
  `pageFlags()` owns that precedence.

Supporting maps, all cleared together on reset or document replacement:

- `state.extraDocuments` — appended PDF bytes by `sourceKey`.
- `state.blankPages` — the dimensions an inserted blank should have.
- `state.blankBytesCache` — generated single-page PDFs, so the same blank is not
  built twice.
- `state.pageSizes` — un-rotated source dimensions keyed `sourceKey:sourceIndex`,
  read when an inserted blank needs to match the page it follows.

Failing to clear any one of them on document replacement leaks the previous
document's geometry into the new one.

## Thresholds

Values that exist as constants because they were tuned, not guessed:

- Preview zoom: 100% minimum, 400% maximum, 25% wheel and pinch step, 50%
  button step. Below 100% the page would be smaller than fit-to-screen, which
  the modal already gives; above 400% pdf.js rasterisation cost stops being
  worth it.
- Export progress reporting starts above 20 pages. Below that the operation
  finishes before a progress indicator would be legible, and showing one makes
  a fast action feel slow. Progress yields to the browser every 10 pages.
- Thumbnail render concurrency is capped at 4 so a long document cannot queue
  hundreds of parallel pdf.js tasks.
- Thumbnails render at 260px wide, capped at 2x device pixel ratio.
- Thumbnails render lazily, 300px before a card enters the viewport.
- The raster cache holds 40 thumbnails, evicting least-recently-painted first.
  That is comfortably more than fits any viewport, so the visible pages are never
  the ones dropped, while a 200-page document cannot grow it without bound.

## Rendering Cost

The board must stay responsive on a 200-page document, which rules out
re-rasterising it on every state change.

- Rasterised thumbnails are cached by `sourceKey:sourceIndex:rotation`. Page
  identity is deliberately excluded so duplicates share one image.
- A structural change (reorder, delete, undo, rotate one page) repaints from that
  cache. Only genuinely new page/rotation combinations reach pdf.js.
- Uncached thumbnails render lazily as their cards approach the viewport, four at
  a time.
- pdf-lib is loaded on demand, on the first operation that writes a PDF. Viewing
  and rearranging use pdf.js only, so the initial download stays smaller.

Anything that measures or rasterises a page invalidates by key, never by
clearing the whole cache. Replacing the document is the one exception, since its
`__original__` keys would otherwise collide.

## Shape Language

Allowed radius:
- 2px
- 4px
- 6px

Do not use uniform 8px radius everywhere.
Avoid pill-shaped UI unless semantically necessary.

## Page Cards

PDF pages are physical sheets, not generic UI cards.

- White surface
- Thin border
- Subtle elevation
- Restrained radius
- No heavy shadow
- Preview is the dominant element
- Page number uses IBM Plex Mono
- Controls appear contextually

Hover:
- page lifts slightly
- contextual actions appear

Selected:
- Signal border/focus
- clear selected state

Dragging:
- page visually lifts
- insertion position uses a vertical Signal indicator

## Interaction

- Every action has visible feedback.
- Delete is reversible with undo.
- Rotate updates the preview immediately.
- Drag-and-drop is animated but restrained.
- Keyboard alternatives are supported.
- No unnecessary confirmation modal for reversible actions.

### Page actions

Contextual page controls stay in one row order: rotate left, rotate right,
duplicate, insert blank, remove. Destructive removal is always last so muscle
memory never puts it under a constructive action.

Duplicate and insert-blank are additive and reversible, so they follow the same
rule as delete: act immediately, report via toast, undo with Ctrl/Cmd + Z. No
confirmation dialog.

On touch, where five targets cannot fit a two-column card, duplicate and
insert-blank move behind a `⋯` toggle that *swaps* the row instead of extending
it. Rotate and remove stay on the surface because they are the frequent actions,
and remove stays last in both states.

An inserted blank page is a real sheet, not a placeholder: it renders as white
paper with the same border and elevation as any other page, and inherits the
dimensions of the page it follows. It carries an `INSERTED` badge in Muted so it
cannot be mistaken for a page whose thumbnail failed — deliberately *not* Signal,
which would frame an intentional action as a problem.

### Preview zoom

The preview opens fit-to-screen. Zoom is an inspection tool, not a layout mode:

- Discrete steps (100%–400%) rather than free scaling, so the level is always
  legible as a number.
- Zoom controls sit centred in the preview toolbar between navigation and
  rotate, with the current percentage in IBM Plex Mono as technical metadata.
- Every input method reaches zoom: buttons, `Ctrl/Cmd + wheel`, keyboard, and
  two-finger pinch on touch. Gestures step by 25% and buttons by 50%.
- Past fit-to-screen the page can be panned by scrolling; the cursor changes to
  `grab` to signal it.
- Changing page returns to fit, so navigation is never trapped inside a zoom.

### Progress feedback

Any operation that can exceed roughly a second reports progress in place rather
than blocking with a modal or spinner overlay:

- The triggering button becomes its own indicator (`Exporting 45%`,
  `Scanning 12/40…`).
- The status bar carries the numeric detail (`EXPORTING 45/100`).
- Long loops yield periodically so the interface keeps painting; a frozen page
  reads as a crash to the user.

## Motion

- Micro interaction: 120–180ms
- Layout movement: 200–280ms
- Preview modal: 240–320ms
- Avoid bounce, elastic and decorative motion.
- Respect prefers-reduced-motion.

## Responsive

Desktop: 4–6 columns depending on viewport.
Laptop: 4–5 columns.
Tablet: 3–4 columns.
Mobile: 2 columns.

Never shrink thumbnails below a usable preview size just to fit more columns.

## Privacy / Storage

PDF files are processed entirely in the browser.

The application does not upload user PDFs to a server.
There is no uploads directory and no server-side temporary PDF storage.

Generated download blobs are revoked after download.

## Do Not Use

### Typography
- Inter font family
- Roboto font family
- System UI as primary typeface
- Arial as primary typeface
- Generic browser/default typography

### Layout
- Purple-to-white gradient hero
- Generic centered SaaS hero
- Three-card equal-width feature grid
- Permanent dashboard sidebar
- Symmetrical marketing-card layouts
- Excessive empty hero space
- Repeated identical UI cards

### Shape / Effects
- Uniform 8px border-radius everywhere
- Large rounded containers without purpose
- Pill-shaped buttons without semantic purpose
- Tailwind shadow-md default
- Heavy drop shadows
- Glassmorphism
- Neon glow
- Decorative gradients

### Content
- Emojis in headers
- Emoji-based navigation icons
- "AI-powered" badges
- Generic AI sparkle icons
- Clichéd AI marketing copy
- Placeholder copy in shipped UI

### PDF pages
- Tiny thumbnails
- Treating pages as generic UI cards
- Hiding page numbers
- Showing every action at all times
- Generic blue selection state
- Generic blue drag indicators

### Interaction
- Unnecessary confirmation dialogs for reversible actions
- Decorative animation
- Bounce/elastic animation
- Excessive hover effects
- Mouse-only drag-and-drop
- Keyboard-only actions with no pointer or touch equivalent
- Interactive elements with no visible focus state

## Changelog

### 2026-08-22
- The full preview now fits the phone screen. The fit scale was derived from
  `window.innerWidth/innerHeight` fractions, which cannot know about the modal
  header, the control row or the safe-area inset, so a landscape or oversized
  page rendered wider than the modal and overflowed horizontally. It is now
  measured from the preview viewport's own content box (`computeFitScale`), and
  re-measured through a `ResizeObserver` when the device rotates or the address
  bar collapses.
- Undo and redo are now visible controls in the top bar, not keyboard-only.
  Previously the toast told users to press Ctrl/Cmd + Z, which is unreachable on
  a touch device.
- The top bar carries the wordmark and a page count; the brand button was
  previously an empty clickable region that silently reset the workspace.
- Inserted blank pages get their own INSERTED badge in Muted. They used to be
  indistinguishable from a page whose thumbnail failed to render.
- Page thumbnails are centred in the sheet, so landscape and rotated pages no
  longer sit at the top with dead space below.
- Global `:focus-visible` ring; Muted darkened to pass AA; monospace metadata
  raised off 8–9px.
- Touch layouts move duplicate and insert-blank behind a `⋯` overflow so four
  32px targets fit a two-column card instead of five wrapping over the page.
- Pinch-to-zoom in the preview, quantised to the same step as Ctrl + wheel.
- Rasterised thumbnails are cached by page and rotation, so reordering, undo and
  a single rotate no longer re-render every page; thumbnails also render lazily
  as cards approach the viewport.
- pdf-lib is loaded on demand, so opening and rearranging a document no longer
  downloads the export library.
- Password-protected PDFs get a specific, actionable message instead of a
  generic failure, and uncaught errors surface as a toast rather than silence.
- The horizontally scrolling toolbar fades its right edge (a mask, not a
  gradient fill) while there is more to reach.

### 2026-08-21
- Export file name is editable in place. The document title is now an input
  styled as display serif with a fixed monospaced `.pdf` suffix beside it — no
  form chrome, only a hover/focus underline in Rule. The source file name moves
  into the meta line, which previews the final download name.
- Multi-file upload. The picker and both drop targets accept several PDFs; the
  source file name is shown under each card in monospace once the workspace is a
  merge, and the document title carries a `+n` count badge (4px radius, not a
  pill). Dropping files on the editor shows a dashed Signal-neutral overlay.
- Added a multi-select mode with Signal-coloured lasso (rubber-band) selection.
  Reordering is paused while the lasso is active so the two drag gestures do
  not compete.
- Added blank page detection. Detected pages use a dashed Signal border and a
  monospaced BLANK badge, and are removed in one undoable step.
- Selection state changes no longer trigger a full board re-render.

### 2026-08-20
- Established Editorial Utility direction.
- Selected Instrument Serif, Plus Jakarta Sans and IBM Plex Mono.
- Established Paper / Ink / Signal palette.
- Removed permanent desktop sidebar.
- Established document-first page board.
- Established restrained shape language.
- Established local-only PDF processing.
