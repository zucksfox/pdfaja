/**
 * Export file name helpers.
 *
 * Kept out of main.js so the sanitising rules can be unit tested without a
 * browser. The rules target the strictest common denominator (Windows), since
 * a download name that is illegal there is silently mangled by the browser.
 */

/** Longest base name we keep, before the `.pdf` extension. */
export const MAX_NAME_LENGTH = 120;

/** Used when the user clears the field entirely. */
export const FALLBACK_NAME = 'document';

/** Suffix added to the source name so an export never shadows the original. */
export const DEFAULT_SUFFIX = '-organized';

// Characters Windows forbids in file names, plus control characters and the
// path separators every platform reserves.
const ILLEGAL = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;

// Windows device names are unusable as file names even with an extension.
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Removes a trailing `.pdf`, case-insensitively.
 *
 * @param {string} name
 * @returns {string}
 */
export function stripPdfExtension(name) {
  return String(name ?? '').replace(/\.pdf$/i, '');
}

/**
 * Makes `name` safe to use as a download file name.
 *
 * Illegal characters become hyphens rather than being dropped, so `a/b` stays
 * readable as `a-b` instead of collapsing to `ab`.
 *
 * @param {string} name
 * @param {object} [options]
 * @param {string} [options.fallback] Returned when nothing usable is left.
 * @returns {string} A base name without an extension.
 */
export function sanitizeFileName(name, options = {}) {
  const fallback = options.fallback ?? FALLBACK_NAME;

  let safe = String(name ?? '')
    .replace(ILLEGAL, '-')
    // Collapse runs of whitespace and hyphens introduced by the replacement.
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .trim()
    // Windows drops trailing dots and spaces, which would change the name
    // after download without telling the user.
    .replace(/[. ]+$/, '')
    .replace(/^\.+/, '')
    .slice(0, MAX_NAME_LENGTH)
    // Slicing can expose a new trailing separator.
    .replace(/[-. ]+$/, '');

  if (!safe) return fallback;
  if (RESERVED.test(safe)) return `${safe}-pdf`;
  return safe;
}

/**
 * Default export name for a freshly opened document: the source name with a
 * suffix, so the download does not collide with the original file.
 *
 * @param {string} sourceName Original file name, with or without `.pdf`.
 * @param {object} [options]
 * @param {string} [options.suffix]
 * @returns {string}
 */
export function deriveExportName(sourceName, options = {}) {
  const suffix = options.suffix ?? DEFAULT_SUFFIX;
  const base = sanitizeFileName(stripPdfExtension(sourceName));
  // Do not stack the suffix if it is already there (re-opening an export).
  if (base.toLowerCase().endsWith(suffix.toLowerCase())) return base;
  return sanitizeFileName(`${base}${suffix}`);
}

/**
 * Final `download` attribute value: a sanitised base name plus one `.pdf`.
 *
 * @param {string} name
 * @returns {string}
 */
export function exportFileName(name) {
  return `${sanitizeFileName(stripPdfExtension(name))}.pdf`;
}
