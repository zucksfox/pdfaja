/**
 * File picking helpers.
 *
 * Kept out of main.js so the accept/skip rules and the summary wording can be
 * unit tested without a browser or a real File object.
 */

/**
 * @param {{name?: string, type?: string}} file
 * @returns {boolean} True when the file looks like a PDF.
 */
export function isPdfFile(file) {
  if (!file) return false;
  if (file.type === 'application/pdf') return true;
  const name = typeof file.name === 'string' ? file.name.toLowerCase() : '';
  return name.endsWith('.pdf');
}

/**
 * Splits a FileList (or array) into PDFs and everything else, preserving order.
 *
 * @param {Iterable<{name?: string, type?: string}>} files
 * @returns {{accepted: object[], skipped: object[]}}
 */
export function partitionPdfFiles(files) {
  const list = files ? [...files] : [];
  return {
    accepted: list.filter(isPdfFile),
    skipped: list.filter((file) => !isPdfFile(file)),
  };
}

function plural(count, singular, pluralForm) {
  return count === 1 ? singular : pluralForm;
}

/**
 * True when a PDF.js load rejection means the file is encrypted rather than
 * broken. PDF.js raises `PasswordException`; the message check is a fallback in
 * case an error crosses a boundary that loses the class.
 *
 * @param {unknown} error
 * @returns {boolean}
 */
export function isPasswordError(error) {
  if (!error || typeof error !== 'object') return false;
  if (error.name === 'PasswordException') return true;
  return typeof error.message === 'string' && /password/i.test(error.message);
}

/**
 * Builds the failure toast for a load batch. Encrypted files get their own
 * sentence because "could not open" gives the user nothing to act on, whereas
 * "remove the password first" does.
 *
 * @param {object} [result]
 * @param {string[]} [result.failed] Names that could not be parsed, encrypted
 *   ones included, so counts stay consistent with summariseLoad().
 * @param {string[]} [result.encrypted] Subset of `failed` that is password
 *   protected.
 * @returns {string} Empty string when nothing failed.
 */
export function loadFailureMessage(result = {}) {
  const { failed = [], encrypted = [] } = result;
  if (!failed.length) return '';

  const encryptedSet = new Set(encrypted);
  const broken = failed.filter((name) => !encryptedSet.has(name));
  const parts = [];

  if (encrypted.length) {
    parts.push(
      `${encrypted.join(', ')} ${plural(encrypted.length, 'is', 'are')} password protected. Remove the password, then open ${plural(encrypted.length, 'it', 'them')} again.`
    );
  }
  if (broken.length) {
    parts.push(`Could not open: ${broken.join(', ')}.`);
  }

  return parts.join(' ');
}

/**
 * Builds the status line shown after a batch of files is loaded.
 *
 * @param {object} [result]
 * @param {{name: string, pages: number}|null} [result.replaced] Document that
 *   replaced the workspace, if any.
 * @param {{name: string, pages: number}[]} [result.added] Appended documents.
 * @param {string[]} [result.failed] Names that could not be parsed.
 * @param {number} [result.skipped] Count of non-PDF files that were ignored.
 * @returns {string} Empty string when nothing happened.
 */
export function summariseLoad(result = {}) {
  const { replaced = null, added = [], failed = [], skipped = 0 } = result;
  const parts = [];

  if (replaced) {
    parts.push(`${replaced.name} · ${replaced.pages} ${plural(replaced.pages, 'page', 'pages')}`);
  }

  if (added.length) {
    const pages = added.reduce((total, source) => total + source.pages, 0);
    parts.push(
      `${pages} ${plural(pages, 'page', 'pages')} added from ${added.length} ${plural(added.length, 'PDF', 'PDFs')}`
    );
  }

  if (failed.length) {
    parts.push(`${failed.length} ${plural(failed.length, 'file', 'files')} could not be opened`);
  }

  if (skipped > 0) {
    parts.push(`${skipped} non-PDF ${plural(skipped, 'file', 'files')} skipped`);
  }

  return parts.join(' · ');
}
