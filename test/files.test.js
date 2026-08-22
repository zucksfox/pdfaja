import test from 'node:test';
import assert from 'node:assert/strict';
import { isPasswordError, isPdfFile, loadFailureMessage, partitionPdfFiles, summariseLoad } from '../src/files.js';

const pdf = (name) => ({ name, type: 'application/pdf' });

test('isPdfFile accepts the PDF mime type', () => {
  assert.equal(isPdfFile({ name: 'a', type: 'application/pdf' }), true);
});

test('isPdfFile accepts a .pdf extension when the mime type is missing', () => {
  assert.equal(isPdfFile({ name: 'Report.PDF', type: '' }), true);
});

test('isPdfFile rejects other files and nullish input', () => {
  assert.equal(isPdfFile({ name: 'notes.txt', type: 'text/plain' }), false);
  assert.equal(isPdfFile(null), false);
  assert.equal(isPdfFile(undefined), false);
});

test('partitionPdfFiles keeps PDFs in order and collects the rest', () => {
  const files = [pdf('a.pdf'), { name: 'b.png', type: 'image/png' }, pdf('c.pdf')];
  const { accepted, skipped } = partitionPdfFiles(files);
  assert.deepEqual(accepted.map((f) => f.name), ['a.pdf', 'c.pdf']);
  assert.deepEqual(skipped.map((f) => f.name), ['b.png']);
});

test('partitionPdfFiles handles an empty or missing list', () => {
  assert.deepEqual(partitionPdfFiles([]), { accepted: [], skipped: [] });
  assert.deepEqual(partitionPdfFiles(null), { accepted: [], skipped: [] });
});

test('summariseLoad returns an empty string when nothing happened', () => {
  assert.equal(summariseLoad(), '');
  assert.equal(summariseLoad({}), '');
});

test('summariseLoad describes a single replaced document', () => {
  assert.equal(
    summariseLoad({ replaced: { name: 'a.pdf', pages: 3 } }),
    'a.pdf · 3 pages'
  );
});

test('summariseLoad totals pages across appended files', () => {
  assert.equal(
    summariseLoad({ added: [{ name: 'a.pdf', pages: 2 }, { name: 'b.pdf', pages: 5 }] }),
    '7 pages added from 2 PDFs'
  );
});

test('summariseLoad uses singular wording for one page and one PDF', () => {
  assert.equal(
    summariseLoad({ added: [{ name: 'a.pdf', pages: 1 }] }),
    '1 page added from 1 PDF'
  );
});

test('summariseLoad reports failures and skipped files', () => {
  assert.equal(
    summariseLoad({ failed: ['broken.pdf'], skipped: 2 }),
    '1 file could not be opened · 2 non-PDF files skipped'
  );
});

test('summariseLoad joins every section of a mixed batch', () => {
  assert.equal(
    summariseLoad({
      replaced: { name: 'base.pdf', pages: 4 },
      added: [{ name: 'extra.pdf', pages: 6 }],
      failed: ['bad.pdf', 'worse.pdf'],
      skipped: 1,
    }),
    'base.pdf · 4 pages · 6 pages added from 1 PDF · 2 files could not be opened · 1 non-PDF file skipped'
  );
});

test('summariseLoad omits the skipped section when the count is zero', () => {
  assert.equal(summariseLoad({ added: [{ name: 'a.pdf', pages: 1 }], skipped: 0 }), '1 page added from 1 PDF');
});

test('isPasswordError recognises the PDF.js exception by name', () => {
  assert.equal(isPasswordError({ name: 'PasswordException', message: 'No password' }), true);
});

test('isPasswordError falls back to the message when the class is lost', () => {
  assert.equal(isPasswordError(new Error('Incorrect Password')), true);
});

test('isPasswordError rejects unrelated errors and nullish input', () => {
  assert.equal(isPasswordError(new Error('Invalid PDF structure')), false);
  assert.equal(isPasswordError(null), false);
  assert.equal(isPasswordError('password'), false);
});

test('loadFailureMessage returns an empty string when nothing failed', () => {
  assert.equal(loadFailureMessage(), '');
  assert.equal(loadFailureMessage({ failed: [] }), '');
});

test('loadFailureMessage gives an encrypted file actionable wording', () => {
  assert.equal(
    loadFailureMessage({ failed: ['locked.pdf'], encrypted: ['locked.pdf'] }),
    'locked.pdf is password protected. Remove the password, then open it again.'
  );
});

test('loadFailureMessage pluralises several encrypted files', () => {
  assert.equal(
    loadFailureMessage({ failed: ['a.pdf', 'b.pdf'], encrypted: ['a.pdf', 'b.pdf'] }),
    'a.pdf, b.pdf are password protected. Remove the password, then open them again.'
  );
});

test('loadFailureMessage separates encrypted files from genuinely broken ones', () => {
  assert.equal(
    loadFailureMessage({ failed: ['locked.pdf', 'broken.pdf'], encrypted: ['locked.pdf'] }),
    'locked.pdf is password protected. Remove the password, then open it again. Could not open: broken.pdf.'
  );
});

test('loadFailureMessage keeps the generic wording when nothing is encrypted', () => {
  assert.equal(
    loadFailureMessage({ failed: ['broken.pdf'] }),
    'Could not open: broken.pdf.'
  );
});
