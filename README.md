# Organize PDF Pages

A Vite + Vanilla JavaScript PDF workspace for reordering, rotating, removing and exporting PDF pages.

## Stack

- Vite
- Vanilla JavaScript
- PDF.js — rendering
- pdf-lib — PDF export/manipulation
- SortableJS — drag and drop

## Run locally

```bash
npm install
npm run dev
```

## Production build

```bash
npm run build
```

Upload the contents of `dist/` to static hosting.

## Privacy

PDFs are processed locally in the browser. No PDF upload endpoint is required and no user PDF is stored on the hosting server.

## Current features

- Drag & drop page reordering
- Page thumbnail preview
- Single select, Ctrl/Cmd multi-select and Shift range select
- Multi-select mode with lasso (rubber-band) selection
- Multi-file upload: pick or drop several PDFs at once and merge them
- Blank page detection with one-click removal
- Duplicate page
- Insert blank page
- Delete pages
- Rotate pages
- Undo / redo (toolbar buttons and keyboard)
- Add pages from other PDFs
- Large page preview with zoom (100%–400%, wheel / pinch / shortcuts)
- Export progress indicator for large documents
- Keyboard shortcuts
- Local-only processing
- Editable export file name
- PDF export
- Responsive desktop/mobile layout

## Working with several PDFs

The file picker and both drop targets accept multiple files:

- From the upload screen, picking or dropping several PDFs makes the first file
  the document and appends the rest in the order the OS reports them.
- `+ Add PDFs` (or dropping files anywhere on the editor) appends every selected
  PDF to the end of the current document.
- One batch is a single undo step, so Ctrl/Cmd + Z removes all pages that were
  just added.
- Non-PDF files are skipped and a file that cannot be parsed is reported by
  name; the rest of the batch still loads.
- Each card shows its source file name once the workspace holds more than one
  PDF, and the document title gets a `+n` badge.

## Naming the export

The document title is an editable field. Whatever it holds becomes the download
file name, so there is nothing to rename after exporting.

- The name defaults to the source file plus `-organized`, and the suffix is not
  stacked twice when an already-exported file is reopened.
- `F2` focuses and selects the field. `Enter` commits, `Escape` reverts.
- The `.pdf` extension is fixed and shown next to the field; typing `.pdf`
  yourself does not produce `name.pdf.pdf`.
- Characters that are illegal in file names (`/ \ : * ? " < > |`, control
  characters) become hyphens, trailing dots and spaces are dropped, and Windows
  device names such as `CON` get a `-pdf` suffix. The `exports as …` hint under
  the field previews the final name while you type.
- Clearing the field falls back to the name derived from the source PDF rather
  than exporting an unnamed file.
- Opening or replacing a document resets the name; appending PDFs keeps it.

The rules live in `src/filename.js` and are covered by `npm test`.

## Duplicating and inserting pages

Each page card carries `⎘` (duplicate) and `＋` (insert blank after) next to the
rotate and remove buttons.

- Duplicate inserts a copy directly after the original. The copy points at the
  same source page and keeps its rotation, so nothing is re-parsed and export
  simply copies that source page twice.
- Insert blank adds an empty page after the selected one, matching that page's
  dimensions so it does not stand out. A4 is used when no size is known yet.
- Blank pages are generated in the browser with pdf-lib and flow through the
  same thumbnail and export paths as real pages.
- An inserted blank is labelled `INSERTED` on its card so it is not mistaken for
  a page whose thumbnail failed to render. That label is deliberately muted
  rather than using the same warning colour as scanner-detected blanks.
- Both actions are single undo steps, and inserted blanks are excluded from the
  `Remove blank pages` scan and from the `+n` merged-source badge.
- On touch screens duplicate and insert-blank sit behind the `⋯` button on the
  card, so four comfortable targets fit instead of five cramped ones.

## Previewing and zooming

Clicking a page opens the large preview. The preview opens fit-to-screen (100%)
and zooms up to 400%.

- `＋` / `−` in the preview toolbar, or `Ctrl/Cmd + wheel` over the page.
- On touch, pinch with two fingers.
- Keyboard: `+` / `-` to zoom, `0` to reset to fit, `←` / `→` to change page,
  `Escape` to close.
- Above 100% the page can be scrolled to pan. Changing page resets the zoom.

## Exporting large documents

Export runs entirely in the browser. For documents over 20 pages the export
button shows a percentage and the status bar shows `EXPORTING n/total`, with the
loop yielding periodically so the browser keeps painting instead of looking
frozen.

## Selecting several pages

Three ways to build a selection:

- Ctrl/Cmd click to add or remove one page, Shift click to extend a range.
- Multi-select mode (toolbar button or `M`): a plain click toggles a page, and
  dragging across empty board space draws a lasso over everything it touches.
  Reordering is paused while the lasso is active.
- Select all with Ctrl/Cmd + A. `Escape` clears the selection or leaves
  multi-select mode.

## Blank page removal

`Remove blank pages` rasterises every page at low resolution, ignores a 4%
margin on each edge so scanner borders are not counted, and treats a page as
blank when less than 0.25% of the remaining pixels are darker than near-white.
Detected pages are removed in one undoable step. If every page looks blank
nothing is removed and the pages are selected for review instead.

The thresholds live in `src/blank.js` and are covered by `npm test`.

## Performance notes

Two things keep a long document usable:

- **Thumbnails are cached as rasters**, keyed by source, page index and
  rotation. Rearranging, deleting, undoing or rotating one page repaints the
  board from those cached images instead of asking pdf.js to render every page
  again. Two duplicates of the same page at the same rotation share one raster.
  The cache holds 40 entries and evicts the least recently painted.
- **Thumbnails render lazily** via `IntersectionObserver` with a 300px margin,
  four at a time, so opening a 200-page PDF does not queue 200 renders up front.

pdf-lib is only loaded on the first write — exporting or inserting a blank page.
Opening and rearranging a document never downloads it.

## Handling problem files

- Password-protected PDFs are reported as such by name, with instructions to
  remove the password, rather than a generic "could not open".
- A file that fails never aborts the rest of the batch.
- Anything that escapes the per-operation error handling surfaces as a toast, so
  a failure is never silent.

## Tests

```bash
npm test
```

Node's built-in test runner covers the blank page detection maths in
`src/blank.js`, the file-batch helpers and failure wording in `src/files.js`, the
export name rules in `src/filename.js`, and the page-mutation, thumbnail-cache
key and zoom logic in `src/pages.js`.
Rendering and PDF export are not covered by automated tests.

## Interaction bugfix
The editor uses a central `render()` dispatcher so rotation, deletion,
undo/redo and other structural changes re-render the workspace correctly.
Selection changes take a lighter path (`updateSelectionUI()`) so thumbnails are
not rasterised again on every click. Page controls are layered above the PDF
canvas and use event delegation-safe click handling.

Fixed in this revision:

- Undo/redo used to drop the `sourceKey` of pages added from a second PDF, so
  they rendered and exported from the wrong document.
- The hidden file input was never reset, so picking the same file twice did
  nothing.
- `Change` and `+ Add PDF` shared one code path, so `Change` appended instead
  of replacing the document.
- Each thumbnail re-parsed its source PDF; source documents are now cached and
  rendered with a small concurrency cap.

