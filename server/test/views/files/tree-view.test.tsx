// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The explorer: folders that open, ticks, what the keys do to files, and where they lead.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/files/index';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { answer, titleOfDialog, viewOf } from '../screen';
import { file, folder, PROJECT } from '../fixtures';

const project = { ...PROJECT, folders: [{ path: '/work/lib', mode: 'in-place' }] };
const listings: Record<string, unknown[]> = {
  '/work/harbor:': [folder('src'), file('a.md')],
  '/work/harbor:src': [file('src/b.ts')],
  '/work/lib:': [],
};

const fake = () =>
  createFakeLink({
    'get-project-tree': { projects: [project] },
    'list-project-directory': (root: string, rel: string) => ({ ok: true, entries: listings[`${root}:${rel}`] }),
    'create-project-entry': { ok: true },
    'manage-project-entry': { ok: true },
    'duplicate-project-entry': { ok: true },
    'paste-project-entry': { ok: true },
    'trash-project-entries': { ok: true },
  });

const tree = viewOf(VIEWS, 'files.tree');
const open = (link = fake(), focusOn?: Record<string, string>) => renderView(tree, { projectId: 'p1', ...(focusOn ? { focusOn } : {}) }, link);

test('folders open and close, and the cursor climbs to the folder above', async () => {
  const screen = await open();
  assert.match(await screen.frame(), /src\//);
  await screen.press('right');
  assert.match(await screen.frame(), /b\.ts/);
  await screen.press('down', 'left', 'left');
  assert.doesNotMatch(await screen.frame(), /b\.ts/);
  await screen.press('left', 'return');
  assert.match(await screen.frame(), /b\.ts/);
  await screen.press('return', 'down', 'right', 'left');
  assert.doesNotMatch(await screen.frame(), /b\.ts/);
  await screen.destroy();
});

test('what is made outside in a folder on screen shows by itself: the tree has its open folders watched', async () => {
  const link = fake();
  const screen = await open(link);
  await screen.press('right');
  const watched = (): unknown[] => link.callsOf('watch-file').map(([path]) => path);
  assert.ok(watched().includes('/work/harbor') && watched().includes('/work/harbor/src'));
  listings['/work/harbor:src'] = [file('src/b.ts'), file('src/outside.ts')];
  await screen.run(() => link.emit('file-changed', '/work/harbor/src'));
  assert.match(await screen.frame(), /outside\.ts/);
  // One of another folder changes nothing here.
  const read = link.callsOf('list-project-directory').length;
  await screen.run(() => link.emit('file-changed', '/work/other'));
  assert.equal(link.callsOf('list-project-directory').length, read);
  listings['/work/harbor:src'] = [file('src/b.ts')];
  await screen.destroy();
  assert.ok(link.callsOf('unwatch-file').some(([path]) => path === '/work/harbor'));
});

test('“New” on the Files tab, as by its key after the prefix, makes a file', async () => {
  const link = fake();
  const screen = await open(link);
  const offered = screen.hosts.stores.commands.offered
    .get()
    .flat()
    .find((command) => command.id === 'new');
  await screen.run(() => offered?.run());
  await answer(screen, 'n.txt');
  // In the folder the cursor is on.
  assert.deepEqual(link.callsOf('create-project-entry'), [['/work/harbor', 'src', 'n.txt', 'file']]);
  await screen.destroy();
});

test('a file asked for shows with its folders open', async () => {
  const screen = await open(fake(), { path: 'src/b.ts' });
  assert.match(await screen.frame(), /b\.ts/);
  await screen.destroy();
});

test('Enter on a file opens the editor, and the other keys lead to their views', async () => {
  const screen = await open();
  await screen.press('down', 'return');
  assert.deepEqual(screen.place(), { viewId: 'files.editor', target: { projectId: 'p1', folder: '/work/harbor', focusOn: { path: 'a.md' } } });
  await screen.press('t');
  assert.deepEqual(screen.place().target.focusOn, { path: 'a.md' });
  await screen.press('up', 't');
  assert.deepEqual(screen.place().target.focusOn, { path: 'src', dir: '1' });
  for (const [key, viewId] of [
    ['s', 'search.text'],
    ['f', 'search.files'],
    ['e', 'files.env'],
    ['o', 'files.listed'],
  ] as const) {
    await screen.press(key);
    assert.equal(screen.place().viewId, viewId);
  }
  await screen.destroy();
});

test('ticks: one, all, the others, none', async () => {
  const screen = await open();
  await screen.press('space');
  assert.match(await screen.frame(), /✓/);
  // The Escape that closes the filter leaves the tick.
  await screen.press('/');
  await screen.type('src');
  await screen.press('escape');
  assert.match(await screen.frame(), /✓/);
  await screen.press('i');
  assert.ok((await screen.frame()).split('\n').some((line) => line.includes('✓') && line.includes('a.md')));
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /✓/);
  await screen.press('a', 'delete');
  assert.equal(titleOfDialog(screen), 'Move 2 items to the Trash?');
  await answer(screen, false);
  await screen.destroy();
});

test('new, rename, duplicate, trash and save a copy ask what they need', async () => {
  const link = fake();
  const screen = await open(link);
  await screen.press('n');
  await answer(screen, 'new.ts');
  await screen.press('shift+n');
  await answer(screen, 'lib');
  await screen.press('down', 'r');
  await answer(screen, 'z.md');
  await screen.press('d');
  await screen.press('delete');
  await answer(screen, true);
  await screen.press('w');
  assert.equal(titleOfDialog(screen), 'Save a copy');
  await answer(screen, null);
  await screen.press('shift+r');
  assert.equal(link.callsOf('create-project-entry').length, 2);
  assert.deepEqual(link.callsOf('manage-project-entry'), [['/work/harbor', 'a.md', 'rename', 'z.md']]);
  assert.equal(link.callsOf('duplicate-project-entry').length, 1);
  assert.equal(link.callsOf('trash-project-entries').length, 1);
  await screen.destroy();
});

test('what is copied or cut is pasted, in another folder too', async () => {
  const link = fake();
  const screen = await open(link);
  await screen.press('v', 'down', 'c', ']', 'v');
  await screen.press('c', 'x', '[', 'down', 'x', 'up', 'v');
  assert.deepEqual(link.callsOf('paste-project-entry'), [
    ['/work/harbor', 'a.md', '/work/lib', '', 'copy'],
    ['/work/harbor', 'a.md', '/work/harbor', 'src', 'move'],
  ]);
  await screen.destroy();
});

test('an empty folder takes no command that needs an entry', async () => {
  const link = fake();
  const screen = await open(link);
  await screen.press(']');
  assert.match(await screen.frame(), /This folder is empty\./);
  await screen.press('right', 'left', 'space', 'r', 'd', 't', 'c', 'x', 'delete', 'w', 'return');
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  assert.equal(screen.place().viewId, 'files.tree');
  await screen.destroy();
});

test('a project that is gone is said', async () => {
  const screen = await renderView(tree, { projectId: 'other', folder: '/x' }, fake());
  assert.match(await screen.frame(), /This project is gone\./);
  await screen.destroy();
  const empty = await renderView(tree, { projectId: 'p1' }, createFakeLink({ 'get-project-tree': { projects: [PROJECT] }, 'list-project-directory': { ok: true } }));
  assert.match(await empty.frame(), /This folder is empty\./);
  await empty.destroy();
});

test('a tree that has not the keyboard offers no “New”', async () => {
  const screen = await renderView(tree, { projectId: 'p1' }, fake(), { focused: false });
  const ids = screen.hosts.stores.commands.offered
    .get()
    .flat()
    .map((command) => command.id);
  assert.equal(ids.includes('new'), false);
  await screen.destroy();
});
