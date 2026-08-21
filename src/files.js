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
