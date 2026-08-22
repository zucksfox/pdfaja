/**
 * Pure page-list transforms and helpers for the organizer.
 *
 * These are side-effect free so they can be unit tested without a DOM or
 * PDF.js. `main.js` owns state, history and rendering; it calls these to
 * compute the next `pages` array.
 */

/** Cache key for a page's rendered source dimensions. */
export function makeSizeKey(page) {
  return `${page.sourceKey || '__original__'}:${page.sourceIndex}`;
}

/**
 * Cache key for a rasterised thumbnail.
 *
 * Rotation is part of the key because a rotated page is a different image, but
 * page *identity* deliberately is not: two duplicates of the same source page at
 * the same rotation are pixel-identical and should share one raster.
 *
 * @param {{sourceKey?: string|null, sourceIndex: number, rotation?: number}} page
 * @returns {string}
 */
export function makeThumbKey(page) {
  const rotation = ((page.rotation || 0) % 360 + 360) % 360;
  return `${makeSizeKey(page)}:${rotation}`;
}

/**
 * Clamps a zoom level to [min, max] and rounds to 2 decimals so repeated
 * increments do not accumulate floating point drift.
 */
export function clampZoom(value, min, max) {
  const rounded = Math.round(value * 100) / 100;
  return Math.min(max, Math.max(min, rounded));
}

/**
 * Fit-to-screen scale for a page inside the space actually available to it.
 *
 * The caller has to pass the *measured* container box, not a fraction of the
 * window: the preview viewport sits inside a modal below a header and above a
 * toolbar and carries its own padding, so any guess based on
 * `window.innerWidth/innerHeight` overshoots and makes a page that should fit
 * overflow and scroll instead.
 *
 * Both axes are honoured, so the result is never wider *or* taller than the box.
 * Degenerate input (a box measured before first layout, a page with no
 * dimensions) falls back to 1 so the preview still renders at natural size.
 *
 * @param {{width: number, height: number}} page - page size in CSS px at scale 1
 * @param {{width: number, height: number}} box - available content box in CSS px
 * @returns {number}
 */
export function computeFitScale(page, box) {
  const scale = Math.min(box.width / page.width, box.height / page.height);
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  return scale;
}

/**
 * Decides which of the two mutually exclusive blank markers a card shows.
 *
 * A page the user inserted is blank by definition, so it must never carry the
 * scanner's warning badge as well — that would suggest it is a problem to fix.
 *
 * @param {object} page
 * @returns {{inserted: boolean, flagged: boolean}}
 */
export function pageFlags(page) {
  const inserted = Boolean(page.isSynthetic);
  return { inserted, flagged: Boolean(page.isBlank) && !inserted };
}

/**
 * Returns a new pages array with a clone of `id` inserted directly after it.
 * The clone shares the same source/rotation and only differs by id, so no PDF
 * is re-parsed. Returns the original array unchanged when `id` is not found.
 *
 * @param {Array<object>} pages
 * @param {string} id
 * @param {string} newId - id for the inserted clone
 */
export function duplicateAt(pages, id, newId) {
  const index = pages.findIndex((p) => p.id === id);
  if (index === -1) return pages;
  const next = pages.slice();
  next.splice(index + 1, 0, { ...pages[index], id: newId });
  return next;
}

/**
 * Returns a new pages array with `blankPage` inserted directly after `id`.
 * Returns the original array unchanged when `id` is not found.
 *
 * @param {Array<object>} pages
 * @param {string} id
 * @param {object} blankPage - fully formed page entry to insert
 */
export function insertAfter(pages, id, blankPage) {
  const index = pages.findIndex((p) => p.id === id);
  if (index === -1) return pages;
  const next = pages.slice();
  next.splice(index + 1, 0, blankPage);
  return next;
}
