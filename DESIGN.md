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
Muted: #77736B
Rule: #D8D2C7
Signal: #D85C3A
White: #FFFFFF

Signal is reserved for:
- destructive actions
- active selection
- drag insertion indicator
- important state changes

Do not use gradients.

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

## Changelog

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
