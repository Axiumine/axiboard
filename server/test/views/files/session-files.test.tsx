// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Browsing the files of a session's own folder, and reading any file of the computer at a place.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { knownDiffs } from '../../../src/ui/agent-shows';
import { openDocument, saveDocument } from '../../../src/views/files/document';
import { fileOf } from '../../../src/views/files/editor-view';
import { VIEWS } from '../../../src/views/files/index';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import type { Screen } from '../../support/harness';
import { renderView } from '../../support/render-view';

const view = VIEWS.find((one) => one.id === 'files.session') ?? assert.fail('no view');
const shown = new Set<Screen>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

const entry = (relativePath: string, type = 'file') => ({ name: relativePath.split('/').pop(), relativePath, type, size: 5, viewable: true, previewType: 'text' });
const FOLDERS: Record<string, unknown> = {
  '': { ok: true, entries: [entry('src', 'directory'), entry('broken', 'directory'), entry('a.md'), { name: 'odd', relativePath: 'odd' }, { name: 7 }, null] },
  src: { ok: true, entries: [entry('src/b.ts')] },
  broken: { ok: false, error: 'no' },
};

const listing = (): FakeLink => createFakeLink({}, { computer: { 'list-project-directory': (_root: string, folder: string) => FOLDERS[folder] } });

async function show(link: FakeLink, folder: string | undefined = '/w/tree') {
  const screen = await renderView(view, { sessionId: 's', ...(folder ? { folder } : {}) }, link);
  shown.add(screen);
  return screen;
}

test('the tree of the session’s folder opens folders and files, and copies paths', async () => {
  const link = listing();
  const screen = await show(link);
  assert.match(await screen.frame(), /tree[\s\S]*src\/[\s\S]*a\.md/);
  assert.deepEqual(link.callsOf('list-project-directory')[0], ['/w/tree', '']);
  await screen.press('return');
  assert.match(await screen.frame(), /b\.ts/);
  await screen.press('return');
  assert.doesNotMatch(await screen.frame(), /b\.ts/);
  await screen.press('right', 'down');
  assert.match(await screen.frame(), /b\.ts/);
  // Left goes to the folder above, then closes it.
  await screen.press('left', 'left');
  assert.doesNotMatch(await screen.frame(), /b\.ts/);
  await screen.press('left');
  await screen.press('y');
  assert.match(await screen.frame(), /clipboard|cannot copy/);
  await screen.press('shift+y', 'shift+r');
  await screen.press('down', 'right');
  assert.match(await screen.frame(), /broken\//);
  await screen.press('down', 'right', 'left', 'return');
  assert.deepEqual(screen.place(), { viewId: 'files.session-file', target: { sessionId: 's', folder: '/w/tree', focusOn: { filePath: '/w/tree/a.md', panel: '1' } } });
});

test('a session with no folder says so, an empty one too, and a folder that cannot be read says why', async () => {
  const none = await show(listing(), '');
  assert.match(await none.frame(), /No project folder available/);
  const empty = await show(createFakeLink({}, { computer: { 'list-project-directory': { ok: true, entries: [] } } }));
  assert.match(await empty.frame(), /This project folder is empty/);
  await empty.press('y', 'shift+y', 'right', 'left', 'r', 'delete');
  assert.doesNotMatch(await empty.frame(), /clipboard|cannot copy/);
  const denied = await show(createFakeLink({}, { computer: { 'list-project-directory': { ok: false, error: 'No permission' } } }));
  assert.match(await denied.frame(), /No permission/);
  const silent = await show(createFakeLink({}, { computer: { 'list-project-directory': null } }));
  assert.match(await silent.frame(), /Unable to load files/);
});

test('any file of the computer is read and saved with the computer’s own channels', async () => {
  const ref = fileOf({ focusOn: { filePath: '/w/a.ts', panel: '1' } }) ?? assert.fail('no file');
  assert.deepEqual(ref, { filePath: '/w/a.ts', anyPath: true });
  const link = createFakeLink(
    {},
    {
      computer: {
        'read-file-for-panel': { ok: true, previewType: 'text', content: 'x', version: 'v1', base64: 7 },
        'save-file-for-panel': { ok: true, version: 'v2' },
      },
    },
  );
  assert.deepEqual(await openDocument(link, ref), { kind: 'text', content: 'x', version: 'v1' });
  assert.deepEqual(await saveDocument(link, ref, { content: 'y', version: 'v1' }), { version: 'v2' });
  assert.deepEqual(link.callsOf('save-file-for-panel'), [['/w/a.ts', 'y', { expectedVersion: 'v1' }]]);
  link.answer('read-file-for-panel', null);
  const refused = await openDocument(link, ref);
  assert.equal(refused.kind === 'refused' && refused.reason, 'Could not open the file.');
});

test('a file asked at a line and a column opens there', async () => {
  const editor = VIEWS.find((one) => one.id === 'files.session-file') ?? assert.fail('no editor');
  const link = createFakeLink({}, { computer: { 'read-file-for-panel': { ok: true, previewType: 'text', content: 'one\ntwo words\nthree\n', version: 'v' } } });
  const screen = await renderView(editor, { sessionId: 's', focusOn: { filePath: '/w/a.ts', panel: '1', line: '2', column: '5' } }, link);
  shown.add(screen);
  assert.match(await screen.frame(), /two words/);
  await screen.type('new ');
  assert.match(await screen.frame(), /two new words/);
});

test('a picture over a phone’s limit is read as the desktop reads it, and one over that says so in true words', async () => {
  const phone = { ok: false, code: 'PREVIEW_UNAVAILABLE', error: 'File is too large to send to the phone' };
  const link = createFakeLink({ 'read-project-file': phone, 'read-listed-file': phone, 'list-project-directory': { ok: true, entries: [{ ...entry('big.png'), size: 40 * 1024 * 1024 }] } }, { computer: { 'read-file-for-panel': { ok: true, previewType: 'image', base64: 'aGVsbG8=' } } });
  assert.deepEqual(await openDocument(link, { root: '/w', path: 'big.png' }), { kind: 'refused', reason: 'The terminal cannot show this file.', type: 'Picture', size: 5, picture: 'aGVsbG8=' });
  assert.deepEqual(link.callsOf('read-file-for-panel'), [['/w/big.png']]);
  link.answer('read-file-for-panel', { ok: false, code: 'PREVIEW_UNAVAILABLE', error: 'File is too large to preview' });
  const reason = async (path: string): Promise<string> => {
    const opened = await openDocument(link, { root: '/w', path });
    return opened.kind === 'refused' ? opened.reason : '';
  };
  assert.equal(await reason('big.png'), 'The picture is larger than 32 MB (40.0 MB).');
  const listed = await openDocument(link, { filePath: '/x/big.pdf' });
  assert.equal(listed.kind === 'refused' && listed.reason, 'The file is larger than 32 MB.');
  const text = await openDocument(link, { filePath: '/x/big.log', anyPath: true });
  assert.equal(text.kind === 'refused' && text.reason, 'The file is larger than 2 MB.');
});

const changing = (): FakeLink => createFakeLink({ 'trash-project-entries': { ok: true } }, { computer: { 'list-project-directory': (_root: string, folder: string) => FOLDERS[folder], 'manage-project-entry': { ok: true } } });

test('a row is renamed with the computer’s own channel, and what goes wrong is said', async () => {
  const link = changing();
  const screen = await show(link);
  await screen.click('a.md');
  await screen.press('r');
  assert.match(await screen.frame(), /Rename a\.md/);
  // The same name, or none given, renames nothing.
  await screen.press('return');
  await screen.press('r', 'escape');
  assert.deepEqual(link.callsOf('manage-project-entry'), []);
  await screen.press('r');
  await screen.type('x');
  await screen.press('return');
  assert.deepEqual(
    link.callsOf('manage-project-entry').map((call) => call.slice(0, 3)),
    [['/w/tree', 'a.md', 'rename']],
  );
  link.answer('manage-project-entry', { ok: false, error: 'That name is taken' });
  await screen.press('r');
  await screen.type('y');
  await screen.press('return');
  assert.match(await screen.frame(), /That name is taken/);
  link.answer('manage-project-entry', null);
  await screen.press('escape', 'r');
  await screen.type('z');
  await screen.press('return');
  assert.match(await screen.frame(), /Could not complete the file action\./);
});

test('a row goes to the Trash only after a yes', async () => {
  const link = changing();
  const screen = await show(link);
  await screen.click('a.md');
  await screen.press('delete');
  await screen.press('n');
  assert.deepEqual(link.callsOf('trash-project-entries'), []);
  await screen.press('delete');
  await screen.press('y');
  assert.deepEqual(link.callsOf('trash-project-entries'), [['/w/tree', ['a.md']]]);
});

test('a file a change waits for, or a folder that holds one, is neither renamed nor trashed', async () => {
  const link = changing();
  const screen = await show(link);
  const diff = { sessionId: 's', diffId: 'd', oldContent: '', newContent: 'x', tabName: 'b.ts' };
  await screen.run(() => knownDiffs(link, { d: { ...diff, oldFilePath: '/w/tree/src/b.ts' } }));
  await screen.press('delete');
  assert.match(await screen.frame(), /Resolve or close the open diff for this item/);
  await screen.run(() => knownDiffs(link, { e: { ...diff, diffId: 'e', oldFilePath: '/w/tree/a.md' } }));
  await screen.press('escape');
  await screen.click('a.md');
  await screen.press('r');
  assert.doesNotMatch(await screen.frame(), /Rename a\.md/);
  assert.deepEqual(link.callsOf('trash-project-entries'), []);
});
