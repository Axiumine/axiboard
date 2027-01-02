// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor: writing and saving, a file somebody else changed, find and replace, and what cannot be shown.
import { getTreeSitterClient } from '@opentui/core';
import assert from 'node:assert/strict';
import type { ReactNode } from 'react';
import { after, test } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/files/index';
import { EditorView } from '../../../src/views/files/editor-view';
import { useStore } from '../../../src/ui/store';
import { unsavedOf } from '../../../src/ui/unsaved';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { png } from '../../support/png';
import { createHosts, renderInShell, renderView, type Hosts } from '../../support/render-view';
import { answer, notice, pause, titleOfDialog, viewOf } from '../screen';
import { V1, V2, V9 } from '../fixtures';

after(() => getTreeSitterClient().destroy());

const editor = viewOf(VIEWS, 'files.editor');
const at = (path: string, more: Record<string, string> = {}): ViewTarget => ({ projectId: 'p1', folder: '/w', focusOn: { path, ...more } });
const text = (content: string) => ({ ok: true, previewType: 'text', content, version: V1 });
const open = (link: FakeLink, target = at('notes.txt')) => renderView(editor, target, link, { width: 120 });
const saved = { ok: true, version: V2 };

test('what is written is marked, and ctrl+s saves it over the version read', async () => {
  const link = createFakeLink({ 'read-project-file': text('hello'), 'save-project-file': saved });
  const screen = await open(link);
  assert.match(await screen.frame(), /hello/);
  await screen.type('X');
  assert.match(await screen.frame(), /Not saved/);
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('save-project-file'), [['/w', 'notes.txt', 'Xhello', V1]]);
  assert.equal(notice(screen), 'Saved');
  assert.doesNotMatch(await screen.frame(), /Not saved/);
  await screen.destroy();
});

test('a saved local.sh says that running sessions keep their environment', async () => {
  const link = createFakeLink({ 'read-project-file': text('A=1'), 'save-project-file': saved });
  const screen = await open(link, at('local.sh'));
  await screen.type('#');
  await screen.press('ctrl+s');
  assert.match(notice(screen) ?? '', /Running sessions keep the environment/);
  await screen.destroy();
});

test('a file that changed is reloaded or kept, as the user says', async () => {
  const link = createFakeLink({ 'read-project-file': text('old'), 'save-project-file': { ok: false, code: 'CHANGED', version: V9 } });
  const screen = await open(link);
  await screen.type('X');
  await screen.press('ctrl+s');
  assert.equal(titleOfDialog(screen), 'The file changed on the computer');
  await answer(screen, 'keep');
  assert.match(await screen.frame(), /Xold/);
  await screen.press('ctrl+s');
  link.answer('read-project-file', text('theirs'));
  await answer(screen, 'reload');
  assert.match(await screen.frame(), /theirs/);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  link.answer('read-project-file', { ok: true, previewType: 'image' });
  link.answer('list-project-directory', { ok: true });
  await screen.press('ctrl+l');
  assert.equal(notice(screen), 'The terminal cannot show this file.');
  await screen.destroy();
});

test('ctrl+l asks before it throws edits away, and says when the file cannot be read', async () => {
  const link = createFakeLink({ 'read-project-file': text('old') });
  const screen = await open(link);
  await screen.press('ctrl+l');
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  await screen.type('X');
  await screen.press('ctrl+l');
  assert.equal(titleOfDialog(screen), 'Reload the file?');
  await answer(screen, false);
  assert.match(await screen.frame(), /Xold/);
  link.answer('read-project-file', { ok: false, code: 'ENOENT' });
  await screen.press('ctrl+l');
  await answer(screen, true);
  assert.equal(notice(screen), 'The file is not there any more.');
  assert.match(await screen.frame(), /Xold/);
  await screen.destroy();
});

test('a file with CRLF line endings keeps them when it is saved', async () => {
  const link = createFakeLink({ 'read-project-file': text('one\r\ntwo\r\n'), 'save-project-file': saved });
  const screen = await open(link);
  assert.doesNotMatch(await screen.frame(), /Not saved/);
  await screen.type('X');
  await screen.press('ctrl+s');
  assert.equal(link.callsOf('save-project-file')[0]?.[2], 'Xone\r\ntwo\r\n');
  assert.doesNotMatch(await screen.frame(), /Not saved/);
  await screen.destroy();
});

test('escape goes back with no question: the edits are kept as a draft', async () => {
  const link = createFakeLink({ 'read-project-file': text('body') });
  const screen = await open(link);
  await screen.run(() => screen.hosts.navigation.navigation.open('files.tree', {}));
  await screen.type('Z');
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  await screen.press('escape');
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  assert.equal(screen.place().viewId, 'files.editor');
  await screen.destroy();
  assert.deepEqual(link.callsOf('draft-set'), [['/w/notes.txt', { content: 'Zbody', base: 'body', over: 'body' }]]);
});

/** The editor as the shell draws it: with the target of the place on top. */
function Follow({ hosts }: Readonly<{ hosts: Hosts }>): ReactNode {
  const { top } = useStore(hosts.navigation.places);
  return <EditorView target={top.target} focused />;
}

test('another file opened in the same place takes over once nothing would be lost', async () => {
  const link = createFakeLink({ 'read-project-file': (_root: string, path: string) => text(`the ${path}`) });
  const hosts = createHosts(link, 'files.editor', at('a.txt'));
  const screen = await renderInShell(<Follow hosts={hosts} />, hosts, { width: 120 });
  const goTo = (target: ViewTarget) => screen.run(() => hosts.navigation.navigation.open('files.editor', target));
  await screen.type('X');
  await goTo(at('b.txt'));
  assert.equal(titleOfDialog(screen), 'Leave without saving?');
  await answer(screen, false);
  assert.match(await screen.frame(), /Xthe a\.txt/);
  await goTo({ projectId: 'p1', folder: '/w' });
  await goTo(at('a.txt', { line: '1' }));
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  assert.match(await screen.frame(), /Xthe a\.txt/);
  await goTo(at('b.txt'));
  await answer(screen, true);
  assert.match(await screen.frame(), /the b\.txt/);
  await screen.destroy();
});

test('find goes through the matches, and replace changes one or all', async () => {
  const link = createFakeLink({ 'read-project-file': text('one two one two one'), 'save-project-file': saved });
  const screen = await open(link);
  await screen.press('ctrl+f');
  await screen.type('one');
  await screen.press('return');
  assert.match(await screen.frame(), /1 of 3|2 of 3/);
  await screen.press('down', 'up', 'alt+c', 'alt+c', 'alt+w', 'alt+r', 'alt+p', 'alt+p');
  await screen.press('ctrl+r');
  await screen.press('tab', 'tab');
  await screen.type('1');
  await screen.press('ctrl+r', 'ctrl+r');
  await screen.press('alt+a', 'alt+a');
  await screen.press('escape');
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('save-project-file')[0]?.[2], '1 two 1 two 1');
  await screen.destroy();
});

test('a toggle of the find bar is clicked too, and a broken expression says why', async () => {
  const screen = await open(createFakeLink({ 'read-project-file': text('abc') }));
  await screen.press('ctrl+f');
  await screen.click(' .* ');
  await screen.type('(');
  assert.match(await screen.frame(), /nterminated|issing/);
  await screen.press('return', 'ctrl+r', 'alt+a');
  await screen.destroy();
});

test('code is highlighted and opens at the line asked for', async () => {
  const link = createFakeLink({ 'read-project-file': text('const a = 1;\nconst b = "two";\n') });
  const screen = await open(link, at('src/a.js', { line: '2' }));
  await pause(screen, 1500);
  await screen.type('//');
  await pause(screen, 1500);
  assert.match(await screen.frame(), /\/\/const b/);
  await screen.destroy();
  // A file of no language is left plain.
  const plain = await open(link, at('notes.txt'));
  await pause(plain);
  await plain.destroy();
});

test('a file to write that is not there opens empty, and the first save makes it', async () => {
  const link = createFakeLink({ 'read-project-file': { ok: false, code: 'ENOENT' }, 'create-project-entry': { ok: true }, 'save-project-file': saved });
  const screen = await open(link, at('note.md', { create: '1' }));
  await screen.type('hi');
  await screen.press('ctrl+s');
  assert.equal(link.callsOf('create-project-entry').length, 1);
  await screen.destroy();
});

test('a picture shows its name, type, size and path', async () => {
  const link = createFakeLink({ 'read-project-file': { ok: true, previewType: 'image', base64: 'aGVsbG8=' }, 'read-listed-file': { ok: true, previewType: 'pptx' } });
  const screen = await open(link, at('logo.png'));
  const frame = await screen.frame();
  assert.match(frame, /Name: logo\.png/);
  assert.match(frame, /Type: Picture/);
  assert.match(frame, /Size: 5 B/);
  assert.match(frame, /Path: \/w\/logo\.png/);
  await screen.press('escape');
  await screen.destroy();
  const listed = await renderView(viewOf(VIEWS, 'files.listed-editor'), { focusOn: { filePath: '/h/deck.pptx' } }, link);
  assert.doesNotMatch(await listed.frame(), /Size:/);
  await listed.destroy();
});

test('a picture the terminal can draw is drawn, with its path under it', async () => {
  const screen = await open(createFakeLink({ 'read-project-file': { ok: true, previewType: 'image', base64: png(4, 4) } }), at('logo.png'));
  assert.match(await screen.frame(), /logo\.png · PNG picture · \d+ B · 4 × 4[\s\S]*Path: \/w\/logo\.png/);
  await screen.press('escape');
  await screen.destroy();
});

test('without a file, or with one that cannot be read, the view says so', async () => {
  for (const target of [{ projectId: 'p1' }, { projectId: 'p1', folder: '/w' }, { projectId: 'p1', focusOn: { path: 'a' } }]) {
    const screen = await renderView(editor, target, createFakeLink());
    assert.match(await screen.frame(), /Choose a file in Files\./);
    await screen.destroy();
  }
  const gone = await open(createFakeLink({ 'read-project-file': { ok: false, code: 'ENOENT' } }));
  assert.match(await gone.frame(), /not there any more/);
  await gone.destroy();
});

test('with no file named, Files is where one is chosen', async () => {
  const target = { projectId: 'p1', folder: '/w' };
  const screen = await renderInShell(<EditorView target={target} focused />, createHosts(createFakeLink(), 'files.editor', target), { width: 100 });
  assert.match(await screen.frame(), /Choose a file in Files\./);
  await screen.destroy();
});

test('a file of mixed line ends that reads back after a save is not one changed under what is typed since', async () => {
  const link = createFakeLink({ 'read-project-file': text('a\r\nb\nc'), 'save-project-file': saved });
  const screen = await open(link);
  await screen.type('X');
  await screen.press('ctrl+s');
  await screen.type('Y');
  // What the computer wrote: every line with its own end.
  link.answer('read-project-file', { ...text('Xa\r\nb\nc'), version: V2 });
  await screen.run(() => link.emit('file-changed', '/w/notes.txt'));
  assert.doesNotMatch(await screen.frame(), /Changed on disk/);
  // Another text there is one to ask about.
  link.answer('read-project-file', { ...text('theirs\r\nb\nc'), version: V9 });
  await screen.run(() => link.emit('file-changed', '/w/notes.txt'));
  assert.match(await screen.frame(), /Changed on disk/);
  await screen.destroy();
});
