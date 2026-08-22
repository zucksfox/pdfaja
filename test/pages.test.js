import test from 'node:test';
import assert from 'node:assert/strict';
import { clampZoom, computeFitScale, duplicateAt, insertAfter, makeSizeKey, makeThumbKey, pageFlags } from '../src/pages.js';

const page = (id, extra = {}) => ({ id, sourceIndex: 0, rotation: 0, sourceKey: null, ...extra });

test('makeSizeKey falls back to __original__ when no sourceKey', () => {
  assert.equal(makeSizeKey({ sourceIndex: 2 }), '__original__:2');
  assert.equal(makeSizeKey({ sourceKey: 'blank-x', sourceIndex: 0 }), 'blank-x:0');
});

test('makeThumbKey includes rotation so a rotated page is a separate raster', () => {
  assert.equal(makeThumbKey({ sourceIndex: 0, rotation: 0 }), '__original__:0:0');
  assert.equal(makeThumbKey({ sourceIndex: 0, rotation: 90 }), '__original__:0:90');
});

test('makeThumbKey normalises rotation so duplicates share one raster', () => {
  // A duplicate has a different page id but the same pixels, so the key must
  // match; 360 and -90 have to fold onto 0 and 270.
  assert.equal(makeThumbKey({ sourceIndex: 3, rotation: 360 }), makeThumbKey({ sourceIndex: 3, rotation: 0 }));
  assert.equal(makeThumbKey({ sourceIndex: 3, rotation: -90 }), '__original__:3:270');
});

test('makeThumbKey treats a missing rotation as zero', () => {
  assert.equal(makeThumbKey({ sourceIndex: 1 }), '__original__:1:0');
});

test('clampZoom keeps values within bounds', () => {
  assert.equal(clampZoom(0.2, 1, 4), 1);
  assert.equal(clampZoom(9, 1, 4), 4);
  assert.equal(clampZoom(2.5, 1, 4), 2.5);
});

test('clampZoom rounds to two decimals to avoid float drift', () => {
  assert.equal(clampZoom(1 + 0.1 + 0.2, 1, 4), 1.3);
});

test('duplicateAt inserts a clone with the new id right after the source', () => {
  const pages = [page('a'), page('b'), page('c')];
  const next = duplicateAt(pages, 'b', 'b2');
  assert.deepEqual(next.map((p) => p.id), ['a', 'b', 'b2', 'c']);
  // Clone copies source/rotation but takes the new id.
  assert.equal(next[2].sourceIndex, pages[1].sourceIndex);
  assert.notEqual(next[2], pages[1]);
});

test('duplicateAt does not mutate the input array', () => {
  const pages = [page('a'), page('b')];
  const next = duplicateAt(pages, 'a', 'a2');
  assert.equal(pages.length, 2);
  assert.equal(next.length, 3);
});

test('duplicateAt returns the original array when the id is missing', () => {
  const pages = [page('a')];
  assert.equal(duplicateAt(pages, 'zzz', 'x'), pages);
});

test('insertAfter places the new page directly after the target', () => {
  const pages = [page('a'), page('b')];
  const blank = page('blank', { isSynthetic: true, sourceKey: 'blank-1' });
  const next = insertAfter(pages, 'a', blank);
  assert.deepEqual(next.map((p) => p.id), ['a', 'blank', 'b']);
  assert.equal(next[1], blank);
});

test('insertAfter does not mutate the input and no-ops on a missing id', () => {
  const pages = [page('a')];
  const blank = page('blank');
  assert.equal(insertAfter(pages, 'nope', blank), pages);
  const next = insertAfter(pages, 'a', blank);
  assert.equal(pages.length, 1);
  assert.equal(next.length, 2);
});

test('pageFlags marks an ordinary page with neither badge', () => {
  assert.deepEqual(pageFlags(page('a')), { inserted: false, flagged: false });
});

test('pageFlags flags a page the scanner found blank', () => {
  assert.deepEqual(pageFlags(page('a', { isBlank: true })), { inserted: false, flagged: true });
});

test('pageFlags never flags an inserted page, even if also marked blank', () => {
  // A synthetic page is blank by design, so the scanner warning would be noise.
  assert.deepEqual(
    pageFlags(page('a', { isSynthetic: true, isBlank: true })),
    { inserted: true, flagged: false }
  );
});

test('computeFitScale limits a portrait page by the container height', () => {
  // A4 portrait in a wide, short box: height is the binding constraint.
  const scale = computeFitScale({ width: 595, height: 842 }, { width: 800, height: 421 });
  assert.equal(scale, 421 / 842);
});

test('computeFitScale limits a landscape page by the container width', () => {
  // This is the mobile overflow case: a wide page in a narrow phone viewport
  // must be scaled down by width, not by height.
  const scale = computeFitScale({ width: 842, height: 595 }, { width: 337, height: 600 });
  assert.equal(scale, 337 / 842);
  // The rendered width must not exceed the box, which is what overflowed before.
  assert.ok(842 * scale <= 337);
});

test('computeFitScale scales a small page up to fill the container', () => {
  // Fit means fit, in both directions: a business-card sized page should not sit
  // tiny in the middle of a desktop modal.
  assert.equal(computeFitScale({ width: 100, height: 100 }, { width: 400, height: 400 }), 4);
});

test('computeFitScale falls back to 1 for a container with no measured size', () => {
  // Happens on the frame before first layout; rendering at natural size is
  // recoverable, NaN or 0 sizing the canvas is not.
  assert.equal(computeFitScale({ width: 595, height: 842 }, { width: 0, height: 0 }), 1);
});

test('computeFitScale falls back to 1 for a page with no dimensions', () => {
  assert.equal(computeFitScale({ width: 0, height: 0 }, { width: 400, height: 400 }), 1);
});
