import test from 'node:test';
import assert from 'node:assert/strict';
import { clampZoom, duplicateAt, insertAfter, makeSizeKey } from '../src/pages.js';

const page = (id, extra = {}) => ({ id, sourceIndex: 0, rotation: 0, sourceKey: null, ...extra });

test('makeSizeKey falls back to __original__ when no sourceKey', () => {
  assert.equal(makeSizeKey({ sourceIndex: 2 }), '__original__:2');
  assert.equal(makeSizeKey({ sourceKey: 'blank-x', sourceIndex: 0 }), 'blank-x:0');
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
