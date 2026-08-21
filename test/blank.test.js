import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BLANK_INK_RATIO,
  BLANK_LUMINANCE,
  inkRatio,
  isBlankPixelData,
  sampleRegion,
} from '../src/blank.js';

/** Builds an RGBA buffer of `count` pixels, all the same grey level. */
function solid(count, level) {
  const data = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    data[i * 4] = level;
    data[i * 4 + 1] = level;
    data[i * 4 + 2] = level;
    data[i * 4 + 3] = 255;
  }
  return data;
}

/** White buffer with the first `inked` pixels painted black. */
function withInk(count, inked) {
  const data = solid(count, 255);
  for (let i = 0; i < inked; i++) {
    data[i * 4] = 0;
    data[i * 4 + 1] = 0;
    data[i * 4 + 2] = 0;
  }
  return data;
}

test('inkRatio reports zero for a pure white page', () => {
  assert.equal(inkRatio(solid(1000, 255)), 0);
});

test('inkRatio reports one for a fully black page', () => {
  assert.equal(inkRatio(solid(1000, 0)), 1);
});

test('inkRatio counts only pixels below the luminance threshold', () => {
  assert.equal(inkRatio(withInk(1000, 250)), 0.25);
});

test('inkRatio treats an empty buffer as blank rather than dividing by zero', () => {
  assert.equal(inkRatio(new Uint8ClampedArray(0)), 0);
});

test('near-white scanner noise is still blank', () => {
  assert.equal(isBlankPixelData(solid(1000, BLANK_LUMINANCE + 4)), true);
});

test('a page with a single line of text is not blank', () => {
  // 1% ink is far above BLANK_INK_RATIO (0.25%).
  assert.equal(isBlankPixelData(withInk(10000, 100)), false);
});

test('a stray speck below the ratio is still blank', () => {
  const pixels = 10000;
  const speck = Math.floor(pixels * BLANK_INK_RATIO) - 1;
  assert.equal(isBlankPixelData(withInk(pixels, speck)), true);
});

test('the blank threshold is exclusive at the boundary', () => {
  const pixels = 10000;
  const atThreshold = pixels * BLANK_INK_RATIO;
  assert.equal(isBlankPixelData(withInk(pixels, atThreshold)), false);
});

test('thresholds can be overridden per call', () => {
  const data = withInk(1000, 100); // 10% ink
  assert.equal(isBlankPixelData(data, { ratio: 0.2 }), true);
  assert.equal(isBlankPixelData(data, { ratio: 0.05 }), false);
});

test('a light grey page counts as ink at a stricter luminance', () => {
  const grey = solid(1000, 240);
  assert.equal(isBlankPixelData(grey), true);
  assert.equal(isBlankPixelData(grey, { luminance: 250 }), false);
});

test('sampleRegion insets the raster on every edge', () => {
  const region = sampleRegion(200, 300, 0.1);
  assert.deepEqual(region, { x: 20, y: 30, width: 160, height: 240 });
});

test('sampleRegion never returns an empty region for tiny rasters', () => {
  const region = sampleRegion(4, 4, 0.5);
  assert.equal(region.width >= 1, true);
  assert.equal(region.height >= 1, true);
});

test('sampleRegion with no margin returns the full raster', () => {
  assert.deepEqual(sampleRegion(120, 160, 0), { x: 0, y: 0, width: 120, height: 160 });
});
