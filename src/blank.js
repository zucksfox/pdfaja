/**
 * Blank page heuristics.
 *
 * Kept separate from main.js so the pixel maths can be unit tested without a
 * browser or a real PDF. main.js owns the rasterisation, this module only
 * looks at pixels.
 */

// A page counts as blank when less than this fraction of the sampled pixels
// contain ink. Scans are never perfectly white, so this is a ratio rather
// than an exact match.
export const BLANK_INK_RATIO = 0.0025;
// Width in CSS pixels used for the detection raster. Small is enough and fast.
export const BLANK_SAMPLE_WIDTH = 200;
// Fraction of each edge ignored, so scanner borders and shadows are skipped.
export const BLANK_EDGE_MARGIN = 0.04;
// Pixels darker than this luma value count as ink (0 = black, 255 = white).
export const BLANK_LUMINANCE = 236;

/**
 * Fraction of pixels in an RGBA buffer that are darker than `luminance`.
 *
 * @param {Uint8ClampedArray|Uint8Array|number[]} data RGBA pixel buffer.
 * @param {number} [luminance=BLANK_LUMINANCE] Ink threshold.
 * @returns {number} Ratio between 0 and 1.
 */
export function inkRatio(data, luminance = BLANK_LUMINANCE) {
  const total = Math.floor(data.length / 4);
  if (!total) return 0;

  let inked = 0;
  for (let i = 0; i < total * 4; i += 4) {
    // Rec. 601 luma is accurate enough for a blank/not-blank decision.
    const luma = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
    if (luma < luminance) inked++;
  }

  return inked / total;
}

/**
 * @param {Uint8ClampedArray|Uint8Array|number[]} data RGBA pixel buffer.
 * @param {object} [options]
 * @param {number} [options.ratio] Maximum ink ratio still considered blank.
 * @param {number} [options.luminance] Ink threshold.
 * @returns {boolean} True when the buffer looks like a blank page.
 */
export function isBlankPixelData(data, options = {}) {
  const { ratio = BLANK_INK_RATIO, luminance = BLANK_LUMINANCE } = options;
  return inkRatio(data, luminance) < ratio;
}

/**
 * Inset rectangle used for sampling, so page edges are excluded.
 *
 * @param {number} width Raster width in pixels.
 * @param {number} height Raster height in pixels.
 * @param {number} [margin=BLANK_EDGE_MARGIN] Fraction of each edge to skip.
 * @returns {{x: number, y: number, width: number, height: number}}
 */
export function sampleRegion(width, height, margin = BLANK_EDGE_MARGIN) {
  const x = Math.floor(width * margin);
  const y = Math.floor(height * margin);
  return {
    x,
    y,
    width: Math.max(1, width - x * 2),
    height: Math.max(1, height - y * 2),
  };
}
