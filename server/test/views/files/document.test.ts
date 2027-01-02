// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opening and saving a file of the editor, and the save of a file somebody else changed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act as actOn } from '../../../src/ui/act';
import { asRead, asTyped, isHeld, withLf } from '../../../src/ui/line-endings';
import { isRecord } from '../../../src/ui/record';
import { createDocument, EMPTY_VERSION, openDocument, refKey, refName, refPath, saveDocument } from '../../../src/views/files/document';
import { saveDraft } from '../../../src/views/files/editor-save';
import { readProject } from '../../../src/views/files/project';
import { createFakeLink } from '../../support/fake-link';
import { fakeDialogs, file, PROJECT, TREE, V1, V2, V3, V9, V10 } from '../fixtures';

const ref = { root: '/w', path: 'src/a.ts' };
const listed = { filePath: '/home/x/notes.md' };
const listing = { ok: true, entries: [file('src/a.ts', { size: 3 * 1024 * 1024 }), file('src/small.bin', { size: 10 })] };

test('a call that says why it did not work is an error', async () => {
  const link = createFakeLink({ 'get-harnesses': { error: 'no' } });
  await assert.rejects(actOn(link, 'get-harnesses'), /^Error: no$/);
  link.answer('get-harnesses', { ok: false });
  await assert.rejects(actOn(link, 'get-harnesses'), /That did not work/);
  link.answer('get-harnesses', null);
  assert.equal(await actOn(link, 'get-harnesses'), null);
  link.answer('get-harnesses', { ok: true, error: '' });
  assert.deepEqual(await actOn(link, 'get-harnesses'), { ok: true, error: '' });
  assert.equal(isRecord(1), false);
});

test('the line endings of a file are kept', () => {
  assert.equal(withLf('a\r\nb\n'), 'a\nb\n');
  assert.equal(asRead('a\nb', 'x\r\ny\r\n'), 'a\r\nb');
  assert.equal(asRead('a\nb', 'x\ny\r\nz\n'), 'a\nb');
  assert.equal(asRead('a\nb', 'no line at all'), 'a\nb');
  // A lone carriage return is a line end to a textarea; and a tie counts as CRLF, as in the editors.
  assert.equal(withLf('a\r\nb\rc\n'), 'a\nb\nc\n');
  assert.equal(asRead('a\nb', 'x\ny\r\nz'), 'a\r\nb');
});

test('a text typed in a textarea is the text it was given until more than its line ends differ', () => {
  assert.equal(asTyped('a\nb\nc', 'a\r\nb\rc'), 'a\r\nb\rc');
  assert.equal(asTyped('a\nc', 'a\r\nb'), 'a\r\nc');
});

test('a file with more than one kind of line end still says a text that differs from it in those alone', () => {
  assert.equal(isHeld('a\r\nb\n', 'a\nb\n'), true);
  assert.equal(isHeld('a\r\nb\r\n', 'a\nb\n'), false);
  assert.equal(isHeld('a\r\nb\n', 'a\nc\n'), false);
  assert.equal(isHeld('a', 'b'), false);
});

test('the project of a view, or that it is gone', async () => {
  const link = createFakeLink({ 'get-project-tree': TREE });
  assert.deepEqual(await readProject(link, 'p1'), PROJECT);
  await assert.rejects(readProject(link, 'other'), /This project is gone\./);
});

test('how a file is named', () => {
  assert.equal(refKey(ref), '/w\nsrc/a.ts');
  assert.equal(refKey(listed), '/home/x/notes.md');
  assert.equal(refPath(ref), '/w/src/a.ts');
  assert.equal(refName(listed), 'notes.md');
  assert.equal(refName({ filePath: '/' }), '/');
});

test('a text opens with its version', async () => {
  const link = createFakeLink({
    'read-project-file': { ok: true, previewType: 'text', content: 'x', version: V1 },
    'read-listed-file': { ok: true, previewType: 'html' },
  });
  assert.deepEqual(await openDocument(link, ref), { kind: 'text', content: 'x', version: V1 });
  assert.deepEqual(await openDocument(link, listed), { kind: 'text', content: '', version: '' });
});

test('a file of no kind that is named opens as text', async () => {
  const link = createFakeLink({ 'read-project-file': { ok: true } });
  assert.deepEqual(await openDocument(link, ref), { kind: 'text', content: '', version: '' });
});

test('a picture shows its type and size', async () => {
  const link = createFakeLink({ 'read-project-file': { ok: true, previewType: 'image', base64: 'aGVsbG8=' }, 'read-listed-file': { ok: true, previewType: 'pdf' } });
  assert.deepEqual(await openDocument(link, ref), { kind: 'refused', reason: 'The terminal cannot show this file.', type: 'Picture', size: 5, picture: 'aGVsbG8=' });
  assert.deepEqual(await openDocument(link, listed), { kind: 'refused', reason: 'The terminal cannot show this file.', type: 'PDF document', size: null });
});

test('a large or binary file is refused with the reason', async () => {
  const link = createFakeLink({ 'read-project-file': { ok: false, code: 'PREVIEW_UNAVAILABLE', error: 'x' }, 'list-project-directory': listing });
  assert.deepEqual(await openDocument(link, ref), { kind: 'refused', reason: 'The file is larger than 2 MB (3.0 MB).', type: 'File', size: 3 * 1024 * 1024 });
  const small = await openDocument(link, { root: '/w', path: 'src/small.bin' });
  assert.equal(small.kind === 'refused' && small.reason, 'This is not a text file.');
  link.answer('list-project-directory', { ok: false });
  assert.equal((await openDocument(link, ref)).kind, 'refused');
  link.answer('read-project-file', { ok: false, error: 'No permission' });
  const denied = await openDocument(link, ref);
  assert.equal(denied.kind === 'refused' && denied.reason, 'No permission');
  link.answer('read-project-file', { ok: false });
  const unknown = await openDocument(link, ref);
  assert.equal(unknown.kind === 'refused' && unknown.reason, 'Could not open the file.');
});

test('a file that is not there is an error, unless it is one to write', async () => {
  const link = createFakeLink({ 'read-project-file': { ok: false, code: 'ENOENT' } });
  await assert.rejects(openDocument(link, ref), /not there any more/);
  assert.deepEqual(await openDocument(link, ref, { create: true }), { kind: 'text', content: '', version: EMPTY_VERSION, missing: true });
});

test('a new file is made in its folder; one that is there stays', async () => {
  const link = createFakeLink({ 'create-project-entry': { ok: true } });
  await createDocument(link, ref);
  await createDocument(link, { root: '/w', path: 'note.md' });
  await createDocument(link, listed);
  assert.deepEqual(link.callsOf('create-project-entry'), [
    ['/w', 'src', 'a.ts', 'file'],
    ['/w', '', 'note.md', 'file'],
  ]);
  link.answer('create-project-entry', () => Promise.reject(new Error('exists')));
  await createDocument(link, ref);
});

test('a save answers the new version, or that the file changed', async () => {
  const link = createFakeLink({ 'save-project-file': { ok: true, version: V2 }, 'save-listed-file': { ok: false, code: 'CHANGED', version: V3 } });
  assert.deepEqual(await saveDocument(link, ref, { content: 'y', version: V1 }), { version: V2 });
  assert.deepEqual(link.callsOf('save-project-file'), [['/w', 'src/a.ts', 'y', V1]]);
  assert.deepEqual(await saveDocument(link, listed, { content: 'y', version: V1 }), { changed: V3 });
  link.answer('save-project-file', { ok: false, error: 'The text is too long' });
  await assert.rejects(saveDocument(link, ref, { content: 'y', version: V1 }), /too long/);
  link.answer('save-project-file', null);
  await assert.rejects(saveDocument(link, ref, { content: 'y', version: V1 }), /was not saved/);
});

test('a kind of line end the user picked is said in the save, which then goes as the window saves', async () => {
  const link = createFakeLink({}, { computer: { 'save-file-for-panel': { ok: true, version: V2 } } });
  assert.deepEqual(await saveDocument(link, ref, { content: 'y\r\n', version: V1, eolChosen: true }), { version: V2 });
  assert.deepEqual(link.callsOf('save-file-for-panel'), [['/w/src/a.ts', 'y\r\n', { expectedVersion: V1, eolChosen: true }]]);
});

const draft = { content: 'mine', version: V1, missing: false };

/** A file that changed: the first save says so, the next one takes. */
const changedOnce = () => {
  let saves = 0;
  return () => (++saves === 1 ? { ok: false, code: 'CHANGED', version: V9 } : { ok: true, version: V10 });
};

test('a changed file is written over only when the user says so', async () => {
  const link = createFakeLink({ 'save-project-file': changedOnce() });
  const dialogs = fakeDialogs('overwrite');
  assert.deepEqual(await saveDraft({ link, dialogs }, ref, draft), { kind: 'saved', version: V10 });
  assert.deepEqual(link.callsOf('save-project-file')[1], ['/w', 'src/a.ts', 'mine', V9]);
  for (const [answer, kind] of [
    ['reload', 'reload'],
    ['keep', 'kept'],
    [null, 'kept'],
  ]) {
    link.answer('save-project-file', changedOnce());
    assert.deepEqual(await saveDraft({ link, dialogs: fakeDialogs(answer) }, ref, draft), { kind });
  }
});

test('a file outside the projects that is gone is made again with the text', async () => {
  const link = createFakeLink({}, { computer: { 'save-file-for-panel': { ok: true, version: V2 } } });
  assert.deepEqual(await saveDraft({ link, dialogs: fakeDialogs() }, { filePath: '/n/gone.md' }, { ...draft, missing: true }), { kind: 'saved', version: V2 });
  assert.deepEqual(link.callsOf('save-file-for-panel'), [['/n/gone.md', 'mine', { create: true }]]);
});

test('a new file is made before it is saved, and a failure is said', async () => {
  const link = createFakeLink({ 'create-project-entry': { ok: true }, 'save-project-file': { ok: true, version: V2 } });
  const dialogs = fakeDialogs();
  assert.deepEqual(await saveDraft({ link, dialogs }, ref, { ...draft, missing: true }), { kind: 'saved', version: V2 });
  assert.equal(link.callsOf('create-project-entry').length, 1);
  link.answer('save-project-file', { ok: false, error: 'disk full' });
  assert.deepEqual(await saveDraft({ link, dialogs }, ref, draft), { kind: 'kept' });
  assert.deepEqual(dialogs.notices, [{ text: 'disk full', kind: 'error' }]);
});
