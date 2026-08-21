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
- Undo / redo
- Add pages from other PDFs
- Large page preview with zoom (100%–400%, wheel / shortcuts)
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

## Tests

```bash
npm test
```

Node's built-in test runner covers the blank page detection maths in
`src/blank.js`, the file-batch helpers in `src/files.js`, the export name
rules in `src/filename.js`, and the page-mutation and zoom logic in `src/pages.js`.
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

