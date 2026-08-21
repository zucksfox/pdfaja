import './style.css';
import { PDFDocument, degrees } from 'pdf-lib';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs?url';
import Sortable from 'sortablejs';
import { BLANK_SAMPLE_WIDTH, isBlankPixelData, sampleRegion } from './blank.js';
import { partitionPdfFiles, summariseLoad } from './files.js';
import { clampZoom, duplicateAt, insertAfter, makeSizeKey } from './pages.js';
import {
  MAX_NAME_LENGTH,
  deriveExportName,
  exportFileName,
  sanitizeFileName,
  stripPdfExtension,
} from './filename.js';

GlobalWorkerOptions.workerSrc = pdfWorker;

const app = document.querySelector('#app');

const state = {
  file: null,
  originalBytes: null,
  // Base name (no extension) used for the exported file. Editable by the user.
  exportName: '',
  pages: [],
  selected: new Set(),
  selectionAnchor: null,
  history: [],
  future: [],
  previewIndex: null,
  // Large-preview zoom level (1 == fit-to-screen). Reset each time it opens.
  previewZoom: 1,
  isExporting: false,
  // Multi-select mode: click toggles selection and dragging draws a marquee.
  selectMode: false,
  isScanning: false,
  // True while a batch of picked/dropped files is being parsed.
  isLoading: false,
  loadProgress: '',
  // Raw bytes of every additional PDF, keyed by sourceKey.
  extraDocuments: new Map(),
  // Parsed PDF.js documents, keyed by sourceKey ('__original__' for the first file).
  pdfCache: new Map(),
  // Inserted blank pages: sourceKey -> { width, height } in PDF points.
  blankPages: new Map(),
  // Generated single-page PDF bytes for blank pages, keyed by sourceKey.
  blankBytesCache: new Map(),
  // Rendered source dimensions per page, so an inserted blank can match its
  // neighbour. Key is `${sourceKey}:${sourceIndex}`.
  pageSizes: new Map(),
  // Whether the next file picked replaces the document or is appended to it.
  fileIntent: 'replace',
  sortable: null,
  suppressNextClick: false,
};

// Thumbnails and blank scans run a few pages at a time so a long document
// does not queue hundreds of parallel PDF.js render tasks.
const RENDER_CONCURRENCY = 4;

// Fallback size (A4 portrait, in PDF points) for an inserted blank page when no
// neighbouring page is available to copy dimensions from.
const A4 = { width: 595.28, height: 841.89 };

// Large-preview zoom bounds. 1 == fit-to-screen.
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

// Matches MAX_NAME_LENGTH in filename.js so the field cannot accept characters
// that sanitizeFileName() would silently discard.
const NAME_INPUT_MAXLENGTH = MAX_NAME_LENGTH;

const uid = () => crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
  }[char]));
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / (1024 ** i)).toFixed(i ? 1 : 0)} ${units[i]}`;
}

function snapshot() {
  // Copy every field, including sourceKey. Dropping sourceKey here used to
  // detach appended pages from their source document after undo/redo.
  return state.pages.map((p) => ({ ...p }));
}

function restoreSnapshot(items) {
  state.pages = items.map((p) => ({ ...p }));
  state.selected.clear();
  state.selectionAnchor = null;
  render();
}

function pushHistory() {
  state.history.push(snapshot());
  if (state.history.length > 50) state.history.shift();
  state.future = [];
}

function undo() {
  if (!state.history.length) return;
  state.future.push(snapshot());
  const previous = state.history.pop();
  restoreSnapshot(previous);
}

function redo() {
  if (!state.future.length) return;
  state.history.push(snapshot());
  const next = state.future.pop();
  restoreSnapshot(next);
}

function pageLabel(index) {
  return String(index + 1).padStart(2, '0');
}

function renderShell() {
  app.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <button class="brand" id="brandBtn" aria-label="Back to upload">
        </button>
        <div class="topbar-center">
        </div>
        <div class="top-actions">
          <button class="button button-dark" id="exportBtn" disabled>Export PDF ↗</button>
        </div>
      </header>

      <main id="main"></main>

      <footer class="statusbar" id="statusbar">
        <span>editpdfaja</span>
        <span id="statusRight"></span>
      </footer>
    </div>

    <div id="modalRoot"></div>
    <input id="fileInput" type="file" accept="application/pdf,.pdf" multiple hidden />
  `;

  // Bound once. Re-selecting the same file only fires `change` because
  // openFilePicker() clears the input value first.
  document.querySelector('#fileInput').addEventListener('change', (e) => {
    const files = [...(e.target.files ?? [])];
    if (files.length) loadFiles(files);
  });
}

function openFilePicker(intent) {
  state.fileIntent = intent;
  const input = document.querySelector('#fileInput');
  input.value = '';
  input.click();
}

function render() {
  if (state.file && state.pages.length) {
    renderEditor();

    // renderEditor() creates fresh canvas elements. Re-render their PDF
    // thumbnails after every state change (delete, reorder, rotate, undo, etc.).
    // Use a microtask so the new DOM is fully attached before PDF.js starts.
    queueMicrotask(() => {
      renderVisibleThumbnails().catch((error) => {
        console.error('thumbnail refresh', error);
      });
    });
  } else {
    renderUpload();
  }
  updateStatus();
}

function renderUpload() {
  const busy = state.isLoading;
  document.querySelector('#main').innerHTML = `
    <section class="upload-page">
      <div class="upload-copy">
        <p class="eyebrow">DOCUMENT WORKSPACE</p>
        <h1>Edit<br><em>PDF Kamu</em></h1>
        <p class="lead">Lebih Gampang & Cepat</p>
      </div>

      <button class="dropzone" id="dropzone" type="button" ${busy ? 'disabled' : ''}>
        <span class="drop-symbol">${busy ? '⋯' : '+'}</span>
        <span class="drop-title">${busy ? escapeHtml(state.loadProgress || 'Opening…') : 'Choose PDFs'}</span>
        <span class="drop-subtitle">${busy ? 'Reading files locally' : 'or drag and drop them here · pick several at once'}</span>
        <span class="privacy-note">LOCAL PROCESSING · NO UPLOAD</span>
      </button>
    </section>
  `;

  const dropzone = document.querySelector('#dropzone');
  dropzone.addEventListener('click', () => openFilePicker('replace'));
  ['dragenter', 'dragover'].forEach((eventName) => {
    dropzone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropzone.classList.add('is-dragging');
    });
  });
  ['dragleave', 'drop'].forEach((eventName) => {
    dropzone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropzone.classList.remove('is-dragging');
    });
  });
  dropzone.addEventListener('drop', (e) => {
    // A drop can carry many files: the first becomes the document, the rest
    // are appended in the order the OS reports them.
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) {
      state.fileIntent = 'replace';
      loadFiles(files);
    }
  });
}

function renderEditor() {
  const main = document.querySelector('#main');
  const fileName = escapeHtml(state.file.name);
  const selectedCount = state.selected.size;
  const allSelected = selectedCount === state.pages.length;
  const sources = sourceNames();
  const busy = state.isLoading;

  main.innerHTML = `
    <section class="editor">
      <div class="document-head">
        <div>
          <p class="eyebrow">CURRENT DOCUMENT</p>
          <div class="document-title-row">
            <div class="name-field">
              <label class="sr-only" for="exportNameInput">Export file name</label>
              <input
                id="exportNameInput"
                class="name-input"
                type="text"
                value="${escapeHtml(state.exportName)}"
                maxlength="${NAME_INPUT_MAXLENGTH}"
                spellcheck="false"
                autocomplete="off"
                enterkeyhint="done"
                aria-describedby="nameHint"
                ${busy ? 'disabled' : ''}
              />
              <span class="name-ext" aria-hidden="true">.pdf</span>
            </div>
            ${sources.length > 1 ? `<span class="merge-tag">+${sources.length - 1}</span>` : ''}
            <button class="text-button" id="changeFileBtn" ${busy ? 'disabled' : ''}>Change</button>
          </div>
          <p class="meta" id="nameHint">
            ${state.pages.length} pages · ${formatBytes(totalSourceBytes())} ·
            ${sources.length > 1
              ? `merged from ${sources.length} PDFs`
              : `from ${fileName}`} ·
            exports as <span class="export-name">${escapeHtml(exportFileName(state.exportName))}</span>
          </p>
        </div>
        <div class="document-stats">
          <span class="stat-number">${String(state.pages.length).padStart(2, '0')}</span>
          <span class="stat-label">PAGES</span>
        </div>
      </div>

      <div class="toolbar" role="toolbar" aria-label="PDF editing tools">
        <div class="toolbar-group">
          <button class="tool-button" id="selectAllBtn">${allSelected ? 'Clear selection' : 'Select all'}</button>
          <button class="tool-button" id="rotateLeftBtn" ${selectedCount ? '' : 'disabled'}>Rotate ↺</button>
          <button class="tool-button" id="rotateRightBtn" ${selectedCount ? '' : 'disabled'}>Rotate ↻</button>
          <button class="tool-button tool-danger" id="deleteBtn" ${selectedCount ? '' : 'disabled'}>Remove${selectedCount ? ` ${selectedCount}` : ''}</button>
        </div>
        <div class="toolbar-group toolbar-right">
          <button
            class="tool-button tool-toggle ${state.selectMode ? 'is-active' : ''}"
            id="multiSelectBtn"
            aria-pressed="${state.selectMode}"
            title="Toggle multi-select (M). Drag across pages to select a group."
          >${state.selectMode ? '✓ Multi-select' : 'Multi-select'}</button>
          <button class="tool-button" id="blankScanBtn" ${state.isScanning || busy ? 'disabled' : ''}>
            ${state.isScanning ? 'Scanning…' : 'Remove blank pages'}
          </button>
          <button
            class="tool-button"
            id="addPdfBtn"
            ${busy ? 'disabled' : ''}
            title="Add one or more PDFs to the end of this document"
          >${busy ? 'Opening…' : '+ Add PDFs'}</button>
        </div>
      </div>

      <div class="board-wrap">
        <div
          class="page-board ${state.selectMode ? 'is-select-mode' : ''}"
          id="pageBoard"
          role="listbox"
          aria-multiselectable="true"
          aria-label="PDF pages"
        >
          ${state.pages.map((page, index) => pageCard(page, index, { showSource: sources.length > 1 })).join('')}
        </div>
        <div class="marquee" id="marquee" aria-hidden="true" hidden></div>
      </div>

      <p class="board-hint">
        ${state.selectMode
          ? 'MULTI-SELECT ON · CLICK TO TOGGLE · DRAG ON EMPTY SPACE TO LASSO · REORDER PAUSED'
          : 'CLICK A PAGE TO PREVIEW · DRAG TO REORDER · CTRL/CMD OR SHIFT CLICK TO SELECT'}
      </p>

      <button class="add-pages" id="addPagesBtn" type="button" ${busy ? 'disabled' : ''}>
        <span>+</span>
        <span>${busy ? 'Opening files…' : 'Add pages from other PDFs'}</span>
      </button>
    </section>
  `;

  bindEditorEvents();
  setupSortable();
  setupMarquee();
  updateStatus();
}

/**
 * Distinct source file names in page order. Used to show that the workspace is
 * a merge of several PDFs and to label pages by origin.
 */
function sourceNames() {
  const names = [];
  for (const page of state.pages) {
    const name = page.sourceName || state.file?.name || 'document.pdf';
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/**
 * Combined size of every loaded source PDF. `state.file.size` alone would
 * under-report a merged workspace.
 */
function totalSourceBytes() {
  let total = state.originalBytes?.byteLength ?? state.file?.size ?? 0;
  for (const bytes of state.extraDocuments.values()) total += bytes.byteLength;
  return total;
}

function pageCard(page, index, options = {}) {
  const selected = state.selected.has(page.id);
  const sourceName = page.sourceName || state.file?.name || '';
  // Only worth showing the origin once more than one PDF is in play.
  const showSource = options.showSource && sourceName;
  return `
    <article
      class="page-card ${selected ? 'is-selected' : ''} ${page.isBlank ? 'is-blank' : ''}"
      data-id="${page.id}"
      data-index="${index}"
      tabindex="0"
      aria-label="Page ${index + 1}${showSource ? ` from ${escapeHtml(sourceName)}` : ''}${selected ? ', selected' : ''}${page.isBlank ? ', detected blank' : ''}"
      aria-selected="${selected}"
      role="option"
    >
      <div class="page-number">${pageLabel(index)}</div>
      <div class="page-preview">
        <canvas class="thumbnail" data-page-id="${page.id}"></canvas>
        <div class="page-loading">Loading</div>
        ${page.isBlank ? '<span class="blank-badge">BLANK</span>' : ''}
      </div>
      ${showSource ? `<p class="page-source" title="${escapeHtml(sourceName)}">${escapeHtml(sourceName)}</p>` : ''}
      <button class="select-toggle" data-action="select" aria-label="${selected ? 'Deselect' : 'Select'} page ${index + 1}">
        ${selected ? '✓' : ''}
      </button>
      <div class="page-actions">
        <button data-action="rotate-left" title="Rotate left" aria-label="Rotate page left">↺</button>
        <button data-action="rotate-right" title="Rotate right" aria-label="Rotate page right">↻</button>
        <button data-action="duplicate" title="Duplicate page" aria-label="Duplicate page">⎘</button>
        <button data-action="insert-blank" title="Insert blank page after" aria-label="Insert blank page after this one">＋</button>
        <button data-action="delete" title="Remove page" aria-label="Remove page">×</button>
      </div>
    </article>
  `;
}

/**
 * Wires the export name field.
 *
 * The raw value is kept while typing so the caret does not jump, and sanitising
 * happens on blur/Enter. The hint below the field always previews the real
 * download name, so illegal characters are visible before exporting.
 */
function bindExportNameField() {
  const input = document.querySelector('#exportNameInput');
  if (!input) return;

  input.addEventListener('input', () => {
    state.exportName = input.value;
    updateExportHint();
  });

  input.addEventListener('blur', () => {
    commitExportName(input);
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitExportName(input);
      input.blur();
      return;
    }
    if (e.key === 'Escape') {
      // Escape reverts the field instead of clearing the page selection.
      e.stopPropagation();
      input.value = state.exportName;
      input.blur();
    }
  });
}

/** Normalises the typed name and reflects the cleaned value back in the field. */
function commitExportName(input) {
  const clean = sanitizeFileName(stripPdfExtension(input.value), {
    fallback: deriveExportName(state.file?.name ?? ''),
  });
  const changed = clean !== input.value;
  state.exportName = clean;
  input.value = clean;
  updateExportHint();
  if (changed) showToast(`File name set to ${exportFileName(clean)}`);
}

/** Keeps the "exports as …" hint in sync without re-rendering the board. */
function updateExportHint() {
  const hint = document.querySelector('#nameHint .export-name');
  if (hint) hint.textContent = exportFileName(state.exportName);
}

function bindEditorEvents() {
  bindExportNameField();

  document.querySelector('#changeFileBtn').onclick = () => {
    // Replacing the document discards the current arrangement, so confirm it
    // the same way the brand/reset button does.
    if (state.history.length
      && !confirm('Replace this document? Your current page changes will be lost.')) return;
    openFilePicker('replace');
  };
  document.querySelector('#addPdfBtn').onclick = () => openFilePicker('append');
  document.querySelector('#addPagesBtn').onclick = () => openFilePicker('append');
  document.querySelector('#multiSelectBtn').onclick = () => setSelectMode(!state.selectMode);
  document.querySelector('#blankScanBtn').onclick = () => removeBlankPages();

  document.querySelector('#selectAllBtn').onclick = () => {
    if (state.selected.size === state.pages.length) {
      state.selected.clear();
      state.selectionAnchor = null;
    } else {
      state.pages.forEach((p) => state.selected.add(p.id));
      state.selectionAnchor = state.pages[0]?.id ?? null;
    }
    updateSelectionUI();
  };

  document.querySelector('#rotateLeftBtn').onclick = () => rotateSelected(-90);
  document.querySelector('#rotateRightBtn').onclick = () => rotateSelected(90);
  document.querySelector('#deleteBtn').onclick = () => deleteSelected();

  setupEditorDropzone();

  document.querySelectorAll('.page-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      const action = e.target.closest('[data-action]')?.dataset.action;
      const id = card.dataset.id;

      // A marquee drag ends with a click event on whatever is under the
      // pointer. Swallow it so the lasso does not also toggle a page.
      if (state.suppressNextClick) {
        state.suppressNextClick = false;
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      if (action) {
        e.preventDefault();
        e.stopPropagation();

        if (action === 'select') {
          // The checkbox always adds to the selection in multi-select mode.
          selectPageWithModifiers(id, {
            ctrlKey: e.ctrlKey || e.metaKey || (state.selectMode && !e.shiftKey),
            shiftKey: e.shiftKey,
          });
          return;
        }
        if (action === 'rotate-left') {
          rotatePages([id], -90);
          return;
        }
        if (action === 'rotate-right') {
          rotatePages([id], 90);
          return;
        }
        if (action === 'duplicate') {
          duplicatePage(id);
          return;
        }
        if (action === 'insert-blank') {
          insertBlankAfter(id);
          return;
        }
        if (action === 'delete') {
          deletePages([id]);
          return;
        }
      }

      // Cmd/Ctrl click on the page itself selects it instead of opening preview.
      if (state.selectMode || e.metaKey || e.ctrlKey || e.shiftKey) {
        e.stopPropagation();
        // In multi-select mode a plain click adds to the selection instead of
        // replacing it, so several pages can be picked without holding a key.
        selectPageWithModifiers(id, {
          ctrlKey: e.ctrlKey || e.metaKey || (state.selectMode && !e.shiftKey),
          shiftKey: e.shiftKey,
        });
        return;
      }

      openPreview(state.pages.findIndex((p) => p.id === id));
    });

    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (state.selectMode) {
          selectPageWithModifiers(card.dataset.id, { ctrlKey: true });
        } else {
          openPreview(state.pages.findIndex((p) => p.id === card.dataset.id));
        }
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deletePages(state.selected.has(card.dataset.id) ? [...state.selected] : [card.dataset.id]);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        state.pages.forEach((p) => state.selected.add(p.id));
        state.selectionAnchor = state.pages[0]?.id ?? null;
        updateSelectionUI();
      }
    });
  });
}

function setSelectMode(enabled) {
  state.selectMode = enabled;
  // Sortable would swallow the marquee gesture, so it is destroyed while the
  // lasso is active and rebuilt when multi-select is turned off.
  render();
  showToast(enabled
    ? 'Multi-select on. Click pages or drag on empty space to lasso.'
    : 'Multi-select off. Drag to reorder again.');
}

/**
 * Repaints only the selection-dependent parts of the editor.
 * Avoids a full render() so thumbnails are not re-rasterised on every click.
 */
function updateSelectionUI() {
  const count = state.selected.size;

  document.querySelectorAll('.page-card').forEach((card) => {
    const selected = state.selected.has(card.dataset.id);
    const index = Number(card.dataset.index);
    const isBlank = state.pages[index]?.isBlank;
    card.classList.toggle('is-selected', selected);
    card.setAttribute('aria-selected', String(selected));
    card.setAttribute(
      'aria-label',
      `Page ${index + 1}${selected ? ', selected' : ''}${isBlank ? ', detected blank' : ''}`
    );
    const toggle = card.querySelector('.select-toggle');
    if (toggle) {
      toggle.textContent = selected ? '✓' : '';
      toggle.setAttribute('aria-label', `${selected ? 'Deselect' : 'Select'} page ${index + 1}`);
    }
  });

  const selectAll = document.querySelector('#selectAllBtn');
  const rotateLeft = document.querySelector('#rotateLeftBtn');
  const rotateRight = document.querySelector('#rotateRightBtn');
  const remove = document.querySelector('#deleteBtn');

  if (selectAll) {
    selectAll.textContent = count && count === state.pages.length ? 'Clear selection' : 'Select all';
  }
  if (rotateLeft) rotateLeft.disabled = !count;
  if (rotateRight) rotateRight.disabled = !count;
  if (remove) {
    remove.disabled = !count;
    remove.textContent = `Remove${count ? ` ${count}` : ''}`;
  }

  updateStatus();
}

/**
 * Lets files be dropped onto the editor to append them, so multi-upload is not
 * limited to the file picker. Drops are appends: replacing the document from
 * here would silently discard the current arrangement.
 */
function setupEditorDropzone() {
  const editor = document.querySelector('.editor');
  if (!editor) return;

  // Counter, not a boolean: dragleave fires when moving between child elements.
  let depth = 0;

  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');

  const clear = () => {
    depth = 0;
    editor.classList.remove('is-file-drag');
  };

  editor.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth += 1;
    editor.classList.add('is-file-drag');
  });

  editor.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });

  editor.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) editor.classList.remove('is-file-drag');
  });

  editor.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    clear();
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!files.length) return;
    state.fileIntent = 'append';
    loadFiles(files);
  });
}

function setupSortable() {
  const board = document.querySelector('#pageBoard');
  if (!board) return;

  state.sortable?.destroy?.();
  state.sortable = null;

  // Drag-to-reorder and drag-to-lasso cannot share the same gesture.
  if (state.selectMode) return;

  state.sortable = Sortable.create(board, {
    animation: 220,
    ghostClass: 'is-ghost',
    chosenClass: 'is-chosen',
    dragClass: 'is-dragging',
    handle: '.page-preview, .page-number',
    draggable: '.page-card',
    onEnd: (evt) => {
      if (evt.oldIndex === evt.newIndex) return;
      pushHistory();
      const [moved] = state.pages.splice(evt.oldIndex, 1);
      state.pages.splice(evt.newIndex, 0, moved);
      render();
    }
  });
}

/**
 * Rubber-band (lasso) selection. Active only in multi-select mode and only
 * when the drag starts on empty board space, so page clicks keep working.
 */
function setupMarquee() {
  const board = document.querySelector('#pageBoard');
  const marquee = document.querySelector('#marquee');
  if (!board || !marquee) return;

  // The marquee is a sibling of the board so it never becomes a sortable item.
  const wrap = marquee.parentElement;

  let origin = null;
  let baseSelection = null;
  let moved = false;

  const boardPoint = (e) => {
    const rect = wrap.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, rect };
  };

  const pointerDown = (e) => {
    if (!state.selectMode || e.button !== 0) return;
    // Touch keeps native scrolling; tapping a card still toggles selection.
    if (e.pointerType === 'touch') return;
    if (e.target.closest('.page-card')) return;

    const point = boardPoint(e);
    origin = { x: point.x, y: point.y };
    baseSelection = e.ctrlKey || e.metaKey || e.shiftKey ? new Set(state.selected) : new Set();
    moved = false;
    board.setPointerCapture?.(e.pointerId);
  };

  const pointerMove = (e) => {
    if (!origin) return;

    const point = boardPoint(e);
    const left = Math.min(origin.x, point.x);
    const top = Math.min(origin.y, point.y);
    const width = Math.abs(point.x - origin.x);
    const height = Math.abs(point.y - origin.y);

    if (!moved && width < 5 && height < 5) return;
    moved = true;

    marquee.hidden = false;
    marquee.style.left = `${left}px`;
    marquee.style.top = `${top}px`;
    marquee.style.width = `${width}px`;
    marquee.style.height = `${height}px`;

    const box = { left, top, right: left + width, bottom: top + height };
    const next = new Set(baseSelection);

    board.querySelectorAll('.page-card').forEach((card) => {
      const cardRect = card.getBoundingClientRect();
      const cardLeft = cardRect.left - point.rect.left;
      const cardTop = cardRect.top - point.rect.top;
      const intersects = cardLeft < box.right
        && cardLeft + cardRect.width > box.left
        && cardTop < box.bottom
        && cardTop + cardRect.height > box.top;
      if (intersects) next.add(card.dataset.id);
    });

    state.selected = next;
    updateSelectionUI();
  };

  const pointerUp = (e) => {
    if (!origin) return;
    board.releasePointerCapture?.(e.pointerId);
    origin = null;
    baseSelection = null;
    marquee.hidden = true;
    if (moved) {
      state.suppressNextClick = true;
      state.selectionAnchor = [...state.selected].at(-1) ?? state.selectionAnchor;
      // The synthetic click after a drag may land outside any card, so clear
      // the guard on the next tick instead of relying on a card handler.
      setTimeout(() => { state.suppressNextClick = false; }, 0);
    }
    moved = false;
  };

  board.addEventListener('pointerdown', pointerDown);
  board.addEventListener('pointermove', pointerMove);
  board.addEventListener('pointerup', pointerUp);
  board.addEventListener('pointercancel', pointerUp);
}

function selectPageWithModifiers(id, event = {}) {
  const index = state.pages.findIndex((page) => page.id === id);
  if (index < 0) return;

  const additive = Boolean(event.ctrlKey || event.metaKey);
  const range = Boolean(event.shiftKey);

  if (range) {
    const anchorIndex = state.pages.findIndex((page) => page.id === state.selectionAnchor);
    const safeAnchor = anchorIndex >= 0 ? anchorIndex : index;
    const start = Math.min(safeAnchor, index);
    const end = Math.max(safeAnchor, index);

    if (!additive) state.selected.clear();

    for (let i = start; i <= end; i++) {
      state.selected.add(state.pages[i].id);
    }
  } else if (additive) {
    if (state.selected.has(id)) {
      state.selected.delete(id);
    } else {
      state.selected.add(id);
    }
    state.selectionAnchor = id;
  } else {
    // Normal click on the selection control toggles only this page.
    if (state.selected.size === 1 && state.selected.has(id)) {
      state.selected.clear();
    } else {
      state.selected.clear();
      state.selected.add(id);
    }
    state.selectionAnchor = id;
  }

  // Selection changes only touch classes and toolbar state, so avoid a full
  // render() that would rasterise every thumbnail again.
  updateSelectionUI();
}

function rotateSelected(amount) {
  rotatePages([...state.selected], amount);
}

function rotatePages(ids, amount) {
  if (!ids.length) return;
  pushHistory();
  const set = new Set(ids);
  state.pages.forEach((page) => {
    if (set.has(page.id)) page.rotation = (page.rotation + amount + 360) % 360;
  });
  render();
}

function deleteSelected() {
  deletePages([...state.selected]);
}

function deletePages(ids) {
  if (!ids.length) return;
  if (state.pages.length - ids.length < 1) {
    showToast('Keep at least one page to export a PDF.');
    return;
  }
  pushHistory();
  const set = new Set(ids);
  state.pages = state.pages.filter((page) => !set.has(page.id));
  state.selected.clear();
  state.selectionAnchor = null;
  render();
}

/**
 * Inserts a copy of a page directly after it. The clone points at the same
 * source page and keeps its rotation, so no PDF is re-parsed — export copies
 * the same source page twice.
 */
function duplicatePage(id) {
  const index = state.pages.findIndex((p) => p.id === id);
  if (index === -1) return;
  pushHistory();
  state.pages = duplicateAt(state.pages, id, uid());
  state.selected.clear();
  state.selectionAnchor = null;
  render();
  showToast('Page duplicated. Undo with Ctrl/Cmd + Z.');
}

/**
 * Inserts an empty page after `id`, matching that page's dimensions so it does
 * not stand out in the document. Blank pages are marked `isSynthetic` and get
 * their own generated single-page PDF as a source, reusing the same export and
 * thumbnail paths as real pages.
 */
function insertBlankAfter(id) {
  const index = state.pages.findIndex((p) => p.id === id);
  if (index === -1) return;
  pushHistory();

  const size = state.pageSizes.get(makeSizeKey(state.pages[index])) || A4;
  const sourceKey = `blank-${uid()}`;
  state.blankPages.set(sourceKey, size);

  state.pages = insertAfter(state.pages, id, {
    id: uid(),
    sourceIndex: 0,
    rotation: 0,
    sourceName: 'Blank page',
    sourceKey,
    isSynthetic: true,
  });
  state.selected.clear();
  state.selectionAnchor = null;
  render();
  showToast('Blank page inserted. Undo with Ctrl/Cmd + Z.');
}

/**
 * Builds (and caches) a one-page PDF for an inserted blank page, so it flows
 * through getSourcePdf / export exactly like a real source document.
 */
async function getBlankPdfBytes(sourceKey) {
  if (state.blankBytesCache.has(sourceKey)) return state.blankBytesCache.get(sourceKey);
  const size = state.blankPages.get(sourceKey) || A4;
  const doc = await PDFDocument.create();
  doc.addPage([size.width, size.height]);
  const bytes = await doc.save();
  state.blankBytesCache.set(sourceKey, bytes);
  return bytes;
}


/**
 * Loads one or more PDFs in a single pass.
 *
 * With intent 'replace' the first accepted PDF becomes the document and the
 * remaining files are appended, so a multi-file pick from the empty state
 * produces one merged workspace. With intent 'append' every file is appended.
 * A failure on one file never aborts the rest; the summary reports what
 * happened.
 *
 * @param {Array<File>} files
 */
async function loadFiles(files) {
  // A second pick while a batch is still parsing would interleave appends and
  // corrupt the history entry, so ignore it. Buttons are disabled meanwhile.
  if (state.isLoading) return;

  const { accepted, skipped } = partitionPdfFiles(files);

  if (!accepted.length) {
    showToast(files.length > 1 ? 'None of those files are PDFs.' : 'Please choose a PDF file.');
    return;
  }

  // 'Change'/dropzone replaces the document, '+ Add PDF' appends to it.
  // Previously both buttons shared one code path, so 'Change' silently appended.
  const replaceFirst = state.fileIntent === 'replace' || !state.file;
  const queue = [...accepted];
  const result = { replaced: null, added: [], failed: [], skipped: skipped.length };

  state.isLoading = true;
  // A full render() here would rasterise every existing thumbnail again for
  // nothing, so only the affected controls are updated.
  if (state.pages.length) updateLoadingUI();
  else renderUpload();

  try {
    if (replaceFirst) {
      const first = queue.shift();
      setLoadProgress(first.name, 1, accepted.length);
      try {
        result.replaced = await replaceWithFile(first);
      } catch (error) {
        console.error('load', first.name, error);
        result.failed.push(first.name);
        // Nothing to append onto if the base document failed to open.
        queue.length = 0;
      }
    }

    // Appends are sequential on purpose: each one parses a document and pushes
    // pages, and one shared history entry per batch keeps undo predictable.
    if (queue.length) {
      pushHistory();
      for (const [index, file] of queue.entries()) {
        setLoadProgress(file.name, index + 1 + (result.replaced ? 1 : 0), accepted.length);
        try {
          result.added.push(await appendPdf(file));
        } catch (error) {
          console.error('load', file.name, error);
          result.failed.push(file.name);
        }
      }
      // A batch where every append failed would leave a no-op undo step.
      if (!result.added.length) state.history.pop();
    }
  } finally {
    state.isLoading = false;
    state.loadProgress = '';
    if (!state.pages.length) resetApp();
    else render();
  }

  const summary = summariseLoad(result);
  if (result.failed.length) {
    showToast(`Could not open: ${result.failed.join(', ')}. ${summary}`);
  } else if (summary && (result.added.length || result.skipped)) {
    showToast(summary);
  }
}

/**
 * Reflects `state.isLoading` on the editor controls without re-rendering the
 * board, so in-flight thumbnails are not thrown away mid-batch.
 */
function updateLoadingUI() {
  const busy = state.isLoading;
  const addPdf = document.querySelector('#addPdfBtn');
  const addPages = document.querySelector('#addPagesBtn');
  const changeFile = document.querySelector('#changeFileBtn');
  const blankScan = document.querySelector('#blankScanBtn');

  if (addPdf) {
    addPdf.disabled = busy;
    addPdf.textContent = busy ? 'Opening…' : '+ Add PDFs';
  }
  if (addPages) {
    addPages.disabled = busy;
    const label = addPages.querySelector('span:last-child');
    if (label) label.textContent = busy ? 'Opening files…' : 'Add pages from other PDFs';
  }
  if (changeFile) changeFile.disabled = busy;
  if (blankScan) blankScan.disabled = busy || state.isScanning;

  // Renaming mid-batch is harmless, but a disabled field matches the other
  // controls and avoids a caret sitting in a form that is about to re-render.
  const nameInput = document.querySelector('#exportNameInput');
  if (nameInput) nameInput.disabled = busy;

  updateStatus();
}

function setLoadProgress(name, current, total) {
  state.loadProgress = total > 1 ? `Opening ${current}/${total} · ${name}` : `Opening ${name}`;
  // The upload screen shows progress in the dropzone; patch the text in place
  // rather than re-rendering, which would drop its event listeners.
  const dropTitle = document.querySelector('#dropzone .drop-title');
  if (dropTitle) dropTitle.textContent = state.loadProgress;
  updateStatus();
}

/** Replaces the workspace with `file`. Throws if the PDF cannot be parsed. */
async function replaceWithFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await getDocument({ data: bytes.slice() }).promise;

  state.file = file;
  state.originalBytes = bytes;
  // A fresh document resets the export name; the user's edit only applies to
  // the workspace it was typed for.
  state.exportName = deriveExportName(file.name);
  state.extraDocuments = new Map();
  state.pdfCache = new Map([['__original__', pdf]]);
  state.pages = Array.from({ length: pdf.numPages }, (_, index) => ({
    id: uid(),
    sourceIndex: index,
    rotation: 0,
    sourceName: file.name,
  }));
  state.selected.clear();
  state.selectionAnchor = null;
  state.history = [];
  state.future = [];

  return { name: file.name, pages: pdf.numPages };
}

/**
 * Appends every page of `file` to the current document. The caller owns the
 * history entry so a multi-file batch undoes as one step.
 *
 * @returns {Promise<{name: string, pages: number}>}
 */
async function appendPdf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sourceKey = `${file.name}-${uid()}`;
  const newPdf = await getDocument({ data: bytes.slice() }).promise;

  state.extraDocuments.set(sourceKey, bytes);
  state.pdfCache.set(sourceKey, newPdf);

  for (let i = 0; i < newPdf.numPages; i++) {
    state.pages.push({
      id: uid(),
      sourceIndex: i,
      rotation: 0,
      sourceName: file.name,
      sourceKey,
    });
  }

  return { name: file.name, pages: newPdf.numPages };
}

/**
 * Returns the parsed PDF.js document for a page, parsing each source file at
 * most once. Re-parsing per thumbnail was the main cost on large documents.
 */
async function getSourcePdf(item) {
  const key = item.sourceKey || '__original__';
  if (state.pdfCache.has(key)) return state.pdfCache.get(key);

  const bytes = item.isSynthetic
    ? await getBlankPdfBytes(key)
    : (key === '__original__' ? state.originalBytes : state.extraDocuments.get(key));
  if (!bytes) throw new Error(`Missing source bytes for ${key}`);

  const doc = await getDocument({ data: bytes.slice() }).promise;
  state.pdfCache.set(key, doc);
  return doc;
}

/** Runs async tasks with a small concurrency cap to keep the UI responsive. */
async function runPool(items, limit, worker) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      await worker(items[index], index);
    }
  });
  await Promise.all(runners);
}

async function renderVisibleThumbnails() {
  if (!state.pages.length) return;

  // Render every thumbnail at low resolution, a few at a time so a long
  // document does not queue hundreds of parallel PDF.js render tasks.
  await runPool(state.pages, RENDER_CONCURRENCY, async (item) => {
    const canvas = document.querySelector(`canvas[data-page-id="${item.id}"]`);
    if (!canvas) return;
    const loading = canvas.parentElement.querySelector('.page-loading');
    try {
      const sourcePdf = await getSourcePdf(item);

      const page = await sourcePdf.getPage(item.sourceIndex + 1);
      const rotation = ((page.rotate || 0) + item.rotation + 360) % 360;
      const baseViewport = page.getViewport({ scale: 1, rotation });
      // Remember the un-rotated source size so an inserted blank page can match
      // the dimensions of the page it was inserted after.
      const unrotated = page.getViewport({ scale: 1, rotation: 0 });
      state.pageSizes.set(makeSizeKey(item), { width: unrotated.width, height: unrotated.height });
      const targetWidth = 260;
      const scale = targetWidth / baseViewport.width;
      const viewport = page.getViewport({ scale, rotation });

      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;

      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      await page.render({ canvasContext: ctx, viewport }).promise;
      loading?.remove();
    } catch (error) {
      console.error('thumbnail', error);
      if (loading) loading.textContent = 'Preview unavailable';
    }
  });
}

/**
 * Rasterises a page at low resolution and measures how much ink it contains.
 * Edge margins are ignored so scanner borders and shadows are not counted.
 * Returns true when the page looks blank.
 */
async function detectBlankPage(item) {
  const sourcePdf = await getSourcePdf(item);
  const page = await sourcePdf.getPage(item.sourceIndex + 1);
  const rotation = ((page.rotate || 0) + item.rotation + 360) % 360;
  const base = page.getViewport({ scale: 1, rotation });
  const scale = BLANK_SAMPLE_WIDTH / base.width;
  const viewport = page.getViewport({ scale, rotation });

  const width = Math.max(1, Math.floor(viewport.width));
  const height = Math.max(1, Math.floor(viewport.height));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  // PDF pages carry no background of their own, so start from white.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  await page.render({ canvasContext: ctx, viewport }).promise;

  const region = sampleRegion(width, height);
  const { data } = ctx.getImageData(region.x, region.y, region.width, region.height);
  return isBlankPixelData(data);
}

/**
 * Scans every page, flags the blank ones and removes them in a single
 * undoable step. Pages that only look blank stay flagged for review when
 * removing them all would empty the document.
 */
async function removeBlankPages() {
  if (state.isScanning || state.isLoading || !state.pages.length) return;

  state.isScanning = true;
  const button = document.querySelector('#blankScanBtn');
  if (button) {
    button.disabled = true;
    button.textContent = 'Scanning…';
  }

  try {
    const blankIds = [];
    let scanned = 0;

    await runPool(state.pages, RENDER_CONCURRENCY, async (item) => {
      try {
        item.isBlank = await detectBlankPage(item);
        if (item.isBlank) blankIds.push(item.id);
      } catch (error) {
        console.error('blank detection', error);
        item.isBlank = false;
      }
      scanned++;
      if (button) button.textContent = `Scanning ${scanned}/${state.pages.length}…`;
    });

    if (!blankIds.length) {
      showToast('No blank pages detected.');
      return;
    }

    if (blankIds.length === state.pages.length) {
      // Every page looks blank: flag them instead of emptying the document.
      state.selected = new Set(blankIds);
      render();
      showToast('Every page looks blank. Nothing removed — review the selection.');
      return;
    }

    const removed = blankIds.length;
    pushHistory();
    const set = new Set(blankIds);
    state.pages = state.pages.filter((page) => !set.has(page.id));
    state.selected.clear();
    state.selectionAnchor = null;
    render();
    showToast(`${removed} blank ${removed === 1 ? 'page' : 'pages'} removed. Undo with Ctrl/Cmd + Z.`);
  } catch (error) {
    console.error(error);
    showToast('Blank page scan failed.');
  } finally {
    state.isScanning = false;
    const current = document.querySelector('#blankScanBtn');
    if (current) {
      current.disabled = false;
      current.textContent = 'Remove blank pages';
    }
  }
}


async function exportPdf() {
  if (!state.pages.length || state.isExporting) return;

  state.isExporting = true;
  const button = document.querySelector('#exportBtn');
  button.disabled = true;
  button.textContent = 'Exporting…';

  // Show per-page progress in the status bar so a large document does not look
  // frozen. The bar is patched directly rather than via render().
  const total = state.pages.length;
  const status = document.querySelector('#statusRight');
  const showProgress = total > 20;

  try {
    const output = await PDFDocument.create();
    const sources = new Map();

    const getSource = async (page) => {
      const key = page.sourceKey || '__original__';
      if (sources.has(key)) return sources.get(key);
      const bytes = page.isSynthetic
        ? await getBlankPdfBytes(key)
        : (key === '__original__' ? state.originalBytes : state.extraDocuments.get(key));
      const doc = await PDFDocument.load(bytes);
      sources.set(key, doc);
      return doc;
    };

    let done = 0;
    for (const page of state.pages) {
      const source = await getSource(page);
      const [copied] = await output.copyPages(source, [page.sourceIndex]);
      const originalRotation = copied.getRotation().angle || 0;
      copied.setRotation(degrees((originalRotation + page.rotation + 360) % 360));
      output.addPage(copied);

      done += 1;
      if (showProgress) {
        const pct = Math.round((done / total) * 100);
        button.textContent = `Exporting ${pct}%`;
        if (status) status.textContent = `EXPORTING ${done}/${total}`;
        // Yield so the browser can paint the progress on long documents.
        if (done % 10 === 0) await new Promise((r) => setTimeout(r, 0));
      }
    }

    const bytes = await output.save();
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exportFileName(state.exportName);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    button.textContent = 'Exported ✓';
    showToast('PDF exported. Your source file remains local.');
    setTimeout(() => {
      if (button) {
        button.textContent = 'Export PDF ↗';
        button.disabled = false;
      }
    }, 1800);
  } catch (error) {
    console.error(error);
    showToast('Export failed. Please try again.');
    button.disabled = false;
    button.textContent = 'Export PDF ↗';
  } finally {
    state.isExporting = false;
    updateStatus();
  }
}

async function openPreview(index) {
  if (index < 0) return;
  // A page change (not a re-render of the same page) resets the zoom so a new
  // page always opens fit-to-screen.
  if (state.previewIndex !== index) state.previewZoom = 1;
  state.previewIndex = index;
  const page = state.pages[index];

  document.querySelector('#modalRoot').innerHTML = `
    <div class="modal-backdrop" id="previewModal">
      <div class="preview-modal" role="dialog" aria-modal="true" aria-label="Page preview">
        <div class="preview-head">
          <span class="eyebrow">PAGE ${pageLabel(index)} / ${String(state.pages.length).padStart(2, '0')}</span>
          <button class="icon-button" id="closePreview" aria-label="Close preview">×</button>
        </div>
        <div class="large-preview" id="largePreviewViewport">
          <canvas id="largeCanvas"></canvas>
        </div>
        <div class="preview-controls">
          <button class="tool-button" id="prevPreview">← Previous</button>
          <div class="zoom-controls">
            <button class="tool-button" id="zoomOut" aria-label="Zoom out">−</button>
            <span id="zoomLabel" class="zoom-label">100%</span>
            <button class="tool-button" id="zoomIn" aria-label="Zoom in">＋</button>
          </div>
          <button class="tool-button" id="rotatePreview">Rotate ↻</button>
          <button class="tool-button" id="nextPreview">Next →</button>
        </div>
      </div>
    </div>
  `;

  document.querySelector('#closePreview').onclick = closePreview;
  document.querySelector('#previewModal').onclick = (e) => {
    if (e.target.id === 'previewModal') closePreview();
  };
  document.querySelector('#prevPreview').onclick = () => {
    if (state.previewIndex > 0) openPreview(state.previewIndex - 1);
  };
  document.querySelector('#nextPreview').onclick = () => {
    if (state.previewIndex < state.pages.length - 1) openPreview(state.previewIndex + 1);
  };
  document.querySelector('#rotatePreview').onclick = () => {
    rotatePages([page.id], 90);
    openPreview(state.previewIndex);
  };
  document.querySelector('#zoomIn').onclick = () => setPreviewZoom(state.previewZoom + 0.5);
  document.querySelector('#zoomOut').onclick = () => setPreviewZoom(state.previewZoom - 0.5);

  // Ctrl/Cmd + wheel and pinch-style trackpad gestures zoom the page.
  const viewportEl = document.querySelector('#largePreviewViewport');
  viewportEl.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    setPreviewZoom(state.previewZoom + (e.deltaY < 0 ? 0.25 : -0.25));
  }, { passive: false });

  await renderLargePreview(page);
  updateZoomUI();
}

/** Clamps and applies a new zoom level, then re-renders the current page. */
function setPreviewZoom(next) {
  const clamped = clampZoom(next, MIN_ZOOM, MAX_ZOOM);
  if (clamped === state.previewZoom) return;
  state.previewZoom = clamped;
  const page = state.pages[state.previewIndex];
  if (page) renderLargePreview(page);
  updateZoomUI();
}

function updateZoomUI() {
  const label = document.querySelector('#zoomLabel');
  if (label) label.textContent = `${Math.round(state.previewZoom * 100)}%`;
  const zoomIn = document.querySelector('#zoomIn');
  const zoomOut = document.querySelector('#zoomOut');
  if (zoomIn) zoomIn.disabled = state.previewZoom >= MAX_ZOOM;
  if (zoomOut) zoomOut.disabled = state.previewZoom <= MIN_ZOOM;
  const viewport = document.querySelector('#largePreviewViewport');
  // Above fit-to-screen the canvas can overflow, so allow scrolling to pan.
  if (viewport) viewport.classList.toggle('is-zoomed', state.previewZoom > 1);
}

async function renderLargePreview(item) {
  const canvas = document.querySelector('#largeCanvas');
  if (!canvas) return;

  const sourcePdf = await getSourcePdf(item);
  const page = await sourcePdf.getPage(item.sourceIndex + 1);
  const rotation = ((page.rotate || 0) + item.rotation + 360) % 360;
  const viewport = page.getViewport({ scale: 1, rotation });
  // On a phone the modal is fullscreen, so use almost the whole width; on a
  // desktop leave room for the surrounding paper and shadow.
  const isNarrow = window.innerWidth <= 700;
  const widthFactor = isNarrow ? 0.9 : 0.62;
  const maxWidth = Math.min(window.innerWidth * widthFactor, 720);
  const maxHeight = window.innerHeight * (isNarrow ? 0.6 : 0.68);
  // Fit-to-screen scale, then multiply by the user's zoom level.
  const fitScale = Math.min(maxWidth / viewport.width, maxHeight / viewport.height);
  const scale = fitScale * state.previewZoom;
  const finalViewport = page.getViewport({ scale, rotation });
  const ratio = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.floor(finalViewport.width * ratio);
  canvas.height = Math.floor(finalViewport.height * ratio);
  canvas.style.width = `${finalViewport.width}px`;
  canvas.style.height = `${finalViewport.height}px`;

  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  await page.render({ canvasContext: ctx, viewport: finalViewport }).promise;
}

function closePreview() {
  document.querySelector('#modalRoot').innerHTML = '';
  state.previewIndex = null;
  state.previewZoom = 1;
}

function updateStatus() {
  const status = document.querySelector('#statusRight');
  const exportButton = document.querySelector('#exportBtn');
  if (!status) return;
  if (state.isLoading && state.loadProgress) {
    status.textContent = state.loadProgress.toUpperCase();
    if (exportButton) exportButton.disabled = true;
    return;
  }
  if (!state.file) {
    status.textContent = 'zucksfox';
    if (exportButton) exportButton.disabled = true;
    return;
  }
  status.textContent = state.selectMode
    ? `${state.pages.length} PAGES · ${state.selected.size} SELECTED · MULTI-SELECT ON · DRAG TO LASSO`
    : `${state.pages.length} PAGES · ${state.selected.size} SELECTED · CLICK TO PREVIEW · SHIFT TO RANGE`;
  if (exportButton) exportButton.disabled = !state.pages.length || state.isExporting;

  const undoButton = document.querySelector('#undoBtn');
  const redoButton = document.querySelector('#redoBtn');
  if (undoButton) undoButton.disabled = state.history.length === 0;
  if (redoButton) redoButton.disabled = state.future.length === 0;
}

function showToast(message) {
  document.querySelectorAll('.toast').forEach((el) => el.remove());
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('is-visible'));
  setTimeout(() => {
    toast.classList.remove('is-visible');
    setTimeout(() => toast.remove(), 220);
  }, 2600);
}

function resetApp() {
  state.file = null;
  state.originalBytes = null;
  state.exportName = '';
  state.pages = [];
  state.selected.clear();
  state.selectionAnchor = null;
  state.history = [];
  state.future = [];
  state.extraDocuments = new Map();
  state.pdfCache = new Map();
  state.blankPages = new Map();
  state.blankBytesCache = new Map();
  state.pageSizes = new Map();
  state.previewIndex = null;
  state.previewZoom = 1;
  state.selectMode = false;
  state.isScanning = false;
  state.isLoading = false;
  state.loadProgress = '';
  state.fileIntent = 'replace';
  state.sortable?.destroy?.();
  state.sortable = null;
  document.querySelector('#fileInput').value = '';
  renderUpload();
  updateStatus();
}

document.addEventListener('click', (e) => {
  if (e.target.id === 'brandBtn') {
    if (state.pages.length) {
      if (!confirm('Start over? Your current changes will be cleared from this browser tab.')) return;
    }
    resetApp();
  }
});

document.addEventListener('keydown', (e) => {
  const modifier = e.ctrlKey || e.metaKey;
  const typing = ['INPUT', 'TEXTAREA'].includes(e.target.tagName) || e.target.isContentEditable;

  // While a text field has focus, leave undo/redo to the browser so Ctrl+Z
  // reverts typing instead of the page arrangement.
  if (!typing) {
    if (modifier && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    }

    if (modifier && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
    }
  }

  if (!state.pages.length || typing) {
    if (e.key === 'Escape') closePreview();
    return;
  }

  // F2 is the conventional rename shortcut; it focuses the export name field.
  if (e.key === 'F2' && state.previewIndex === null) {
    e.preventDefault();
    const input = document.querySelector('#exportNameInput');
    input?.focus();
    input?.select();
    return;
  }

  // Select all works anywhere in the workspace, not only on a focused card.
  if (modifier && e.key.toLowerCase() === 'a' && state.previewIndex === null) {
    e.preventDefault();
    state.pages.forEach((p) => state.selected.add(p.id));
    state.selectionAnchor = state.pages[0]?.id ?? null;
    updateSelectionUI();
    return;
  }

  // M toggles multi-select mode.
  if (!modifier && e.key.toLowerCase() === 'm' && state.previewIndex === null) {
    e.preventDefault();
    setSelectMode(!state.selectMode);
    return;
  }

  if (!modifier && (e.key === 'Delete' || e.key === 'Backspace')
    && state.selected.size && state.previewIndex === null
    && !e.target.closest('.page-card')) {
    e.preventDefault();
    deleteSelected();
    return;
  }

  // Preview-only shortcuts: arrows step pages, +/- and 0 control zoom.
  if (state.previewIndex !== null) {
    if (e.key === 'ArrowLeft' && state.previewIndex > 0) {
      e.preventDefault();
      openPreview(state.previewIndex - 1);
      return;
    }
    if (e.key === 'ArrowRight' && state.previewIndex < state.pages.length - 1) {
      e.preventDefault();
      openPreview(state.previewIndex + 1);
      return;
    }
    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      setPreviewZoom(state.previewZoom + 0.5);
      return;
    }
    if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      setPreviewZoom(state.previewZoom - 0.5);
      return;
    }
    if (e.key === '0') {
      e.preventDefault();
      setPreviewZoom(1);
      return;
    }
  }

  if (e.key === 'Escape') {
    if (state.previewIndex !== null) {
      closePreview();
    } else if (state.selectMode) {
      setSelectMode(false);
    } else if (state.selected.size) {
      state.selected.clear();
      state.selectionAnchor = null;
      updateSelectionUI();
    }
  }
});

window.addEventListener('beforeunload', (e) => {
  if (state.pages.length && state.history.length) {
    e.preventDefault();
    e.returnValue = '';
  }
});

document.addEventListener('click', (e) => {
  if (e.target.id === 'undoBtn') undo();
  if (e.target.id === 'redoBtn') redo();
  if (e.target.id === 'exportBtn') exportPdf();
});

renderShell();
renderUpload();
updateStatus();
