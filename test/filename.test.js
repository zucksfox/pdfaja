import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SUFFIX,
  FALLBACK_NAME,
  MAX_NAME_LENGTH,
  deriveExportName,
  exportFileName,
  sanitizeFileName,
  stripPdfExtension,
} from '../src/filename.js';

test('stripPdfExtension removes a trailing .pdf in any case', () => {
  assert.equal(stripPdfExtension('report.pdf'), 'report');
  assert.equal(stripPdfExtension('report.PDF'), 'report');
  assert.equal(stripPdfExtension('report'), 'report');
});

test('stripPdfExtension keeps .pdf that is not at the end', () => {
  assert.equal(stripPdfExtension('a.pdf.backup'), 'a.pdf.backup');
});

test('stripPdfExtension handles nullish input', () => {
  assert.equal(stripPdfExtension(null), '');
  assert.equal(stripPdfExtension(undefined), '');
});

test('sanitizeFileName keeps ordinary names untouched', () => {
  assert.equal(sanitizeFileName('Invoice 2026 final'), 'Invoice 2026 final');
});

test('sanitizeFileName replaces illegal characters with hyphens', () => {
  assert.equal(sanitizeFileName('a/b\\c:d*e?f'), 'a-b-c-d-e-f');
});

test('sanitizeFileName collapses repeated hyphens and whitespace', () => {
  assert.equal(sanitizeFileName('a///b   c'), 'a-b c');
});

test('sanitizeFileName strips control characters', () => {
  assert.equal(sanitizeFileName('a\u0000b\u001fc'), 'a-b-c');
});

test('sanitizeFileName removes trailing dots and spaces Windows would drop', () => {
  assert.equal(sanitizeFileName('report...  '), 'report');
});

test('sanitizeFileName removes leading dots so the file is not hidden', () => {
  assert.equal(sanitizeFileName('..hidden'), 'hidden');
});

test('sanitizeFileName falls back when nothing usable is left', () => {
  assert.equal(sanitizeFileName('   '), FALLBACK_NAME);
  assert.equal(sanitizeFileName('///'), FALLBACK_NAME);
  assert.equal(sanitizeFileName(''), FALLBACK_NAME);
});

test('sanitizeFileName accepts a custom fallback', () => {
  assert.equal(sanitizeFileName('', { fallback: 'merged' }), 'merged');
});

test('sanitizeFileName escapes Windows reserved device names', () => {
  assert.equal(sanitizeFileName('CON'), 'CON-pdf');
  assert.equal(sanitizeFileName('lpt1'), 'lpt1-pdf');
  // Only an exact match is reserved.
  assert.equal(sanitizeFileName('console'), 'console');
});

test('sanitizeFileName truncates to the maximum length without a trailing separator', () => {
  const long = `${'a'.repeat(MAX_NAME_LENGTH - 1)}-bbb`;
  const result = sanitizeFileName(long);
  assert.equal(result.length, MAX_NAME_LENGTH - 1);
  assert.equal(result.endsWith('a'), true);
});

test('deriveExportName appends the suffix to the source name', () => {
  assert.equal(deriveExportName('report.pdf'), `report${DEFAULT_SUFFIX}`);
});

test('deriveExportName does not stack the suffix twice', () => {
  assert.equal(deriveExportName('report-organized.pdf'), 'report-organized');
  assert.equal(deriveExportName('report-ORGANIZED.pdf'), 'report-ORGANIZED');
});

test('deriveExportName accepts a custom suffix', () => {
  assert.equal(deriveExportName('report.pdf', { suffix: '-merged' }), 'report-merged');
});

test('deriveExportName sanitises the source name', () => {
  assert.equal(deriveExportName('a/b.pdf'), `a-b${DEFAULT_SUFFIX}`);
});

test('exportFileName adds exactly one .pdf extension', () => {
  assert.equal(exportFileName('report'), 'report.pdf');
  assert.equal(exportFileName('report.pdf'), 'report.pdf');
  assert.equal(exportFileName('report.PDF'), 'report.pdf');
});

test('exportFileName sanitises and never returns a bare extension', () => {
  assert.equal(exportFileName('  '), `${FALLBACK_NAME}.pdf`);
  assert.equal(exportFileName('my:file'), 'my-file.pdf');
});
