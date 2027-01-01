// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Opened files list: pins of files and of projects and their order, several opened at once, a file added by path.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { FilesFront } from '../../../src/views/files/editor-front';
import { EDITOR_TABS, type Tab } from '../../../src/views/files/editor-tabs';
import { VIEWS } from '../../../src/views/files/index';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { PROJECT } from '../fixtures';
import { answer, notice, titleOfDialog, viewOf } from '../screen';
import { renderView } from '../support/screens';

const listed = viewOf(VIEWS, 'files.listed');

const entry = (filePath: string, more: object = {}) => ({ filePath, filename: filePath.split('/').pop(), displayPath: filePath, exists: true, openedAt: '', modified: null, ...more });

// A project's group is pinned by its folder.
const OPENED = {
  opened: [entry('/n/a.md'), entry('/n/b.md'), entry('/n/gone.md', { exists: false })],
  pinned: [entry('/n/a.md'), entry('/n/b.md'), entry('/work/harbor/p.md'), entry('/work/reef/r.md')],
  pinnedProjects: ['/work/harbor', '/work/reef'],
};

const engine = (more: Record<string, unknown> = {}): FakeLink =>
  createFakeLink(
    {
      'get-opened-files': OPENED,
      'get-memories': { global: { files: [] }, projects: [{ folder: 'f1', projectPath: '/agents', shortName: 'agents', files: [entry('/agents/CLAUDE.md', { modified: '' })] }] },
      'get-project-tree': { projects: [PROJECT, { ...PROJECT, id: 'p2', name: 'reef', root: '/work/reef' }] },
      'set-file-pinned': { ok: true },
      'remove-opened-file': { ok: true },
    },
    { computer: { 'move-pinned-file': null, 'set-files-project-pinned': null, 'move-pinned-files-project': null, 'add-opened-files': { opened: [], pinned: [], added: ['/x/y.md'] }, ...more } },
  );

const open = (link: FakeLink): Promise<Rendered> => renderView(listed, {}, link, { width: 120, height: 40 });

/** Moves the cursor from the top by `downs` rows. */
const to = (screen: Rendered, downs: number): Promise<void> => screen.press('home', ...Array.from({ length: downs }, () => 'down'));

const textOfDialog = (screen: Rendered): string => {
  const asked = screen.hosts.dialogs.asked.get()[0];
  return asked?.kind === 'confirm' ? asked.text : '';
};

const tab = (path: string, used = 1): Tab => ({ path, pinned: false, used });

/** The cursor on the one row that says `words`: the filter finds it, and Escape leaves the cursor there. */
async function toRow(screen: Rendered, words: string): Promise<void> {
  await screen.press('/');
  await screen.type(words);
  await screen.press('escape');
}

// Pinned: a (1), b (2); then the pinned projects harbor (3) with p (4), reef (5) with r (6); then Opened (7): a, b, gone.
test('a pinned file moves among the pinned ones, and a pinned project among the pinned ones', async () => {
  const link = engine();
  const screen = await open(link);
  await to(screen, 1);
  await screen.press('shift+up');
  assert.deepEqual(link.callsOf('move-pinned-file'), []);
  await screen.press('shift+down');
  assert.deepEqual(link.callsOf('move-pinned-file'), [['/n/a.md', 1]]);
  await to(screen, 3);
  await screen.press('shift+down');
  assert.deepEqual(link.callsOf('move-pinned-files-project'), [['/work/harbor', 1]]);
  await screen.press('p');
  assert.deepEqual(link.callsOf('set-files-project-pinned'), [['/work/harbor', false]]);
  await to(screen, 0);
  await screen.press('p', 'shift+down', '.');
  assert.equal(titleOfDialog(screen), undefined);
  assert.equal(link.callsOf('set-files-project-pinned').length, 1);
});

test('the menu of a file and of a project, with the desktop’s words', async () => {
  const link = engine();
  const screen = await open(link);
  await to(screen, 2);
  await screen.press('.');
  await answer(screen, 'up');
  await screen.press('.');
  await answer(screen, 'down');
  await screen.press('.');
  await answer(screen, 'pin');
  assert.deepEqual(link.callsOf('set-file-pinned'), [['/n/b.md', false]]);
  // It is pinned: taking it off the list asks first.
  await screen.press('.');
  await answer(screen, 'remove');
  assert.equal(titleOfDialog(screen), 'Remove from list?');
  assert.match(textOfDialog(screen), /^“b\.md” is pinned\./);
  await answer(screen, false);
  assert.deepEqual(link.callsOf('remove-opened-file'), []);
  await screen.press('delete');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('remove-opened-file'), [['/n/b.md']]);
  await screen.press('.');
  await answer(screen, 'who');
  assert.deepEqual(screen.place(), { viewId: 'agents.who', target: { focusOn: { filePath: '/n/b.md' } } });
  await screen.press('.');
  await answer(screen, 'open');
  assert.equal(screen.place().viewId, 'files.listed-editor');
  await screen.rightClick('harbor');
  await answer(screen, 'down');
  await screen.press('.');
  await answer(screen, 'up');
  await screen.press('.');
  await answer(screen, 'pin');
  await screen.press('.');
  await answer(screen, null);
  assert.equal(link.callsOf('set-files-project-pinned').length, 1);
});

test('space ticks files, Enter opens them all, and Escape clears', async () => {
  const screen = await open(engine());
  await to(screen, 1);
  await screen.press('space', 'down', 'space');
  assert.match(await screen.frame(), /2 selected/);
  await screen.press('.');
  await answer(screen, 'clear');
  assert.doesNotMatch(await screen.frame(), /selected/);
  await to(screen, 1);
  await screen.press('space', 'space');
  await screen.press('space', 'down', 'space', 'return');
  assert.deepEqual(screen.place(), { viewId: 'files.listed-editor', target: { focusOn: { filePath: '/n/a.md', also: '["/n/a.md","/n/b.md"]' } } });
  assert.doesNotMatch(await screen.frame(), /selected/);
  await screen.press('space', '.');
  await answer(screen, 'open-all');
  await screen.press('space', 'escape', 'shift+r');
  await to(screen, 0);
  await screen.press('space');
  assert.doesNotMatch(await screen.frame(), /selected/);
});

test('a file that is gone cannot be opened, and a move that is refused says why', async () => {
  const link = engine();
  link.answer('move-pinned-file', () => Promise.reject(new Error('disk full')));
  const screen = await open(link);
  await to(screen, 1);
  await screen.press('shift+down');
  assert.equal(notice(screen), 'disk full');
  await screen.press('/');
  await screen.type('gone');
  await screen.press('return');
  assert.equal(titleOfDialog(screen), 'The file is gone');
  assert.equal(textOfDialog(screen), 'gone.md is no longer at\n/n/gone.md\n\nRemove it from the list?');
  await answer(screen, false);
  assert.deepEqual(link.callsOf('remove-opened-file'), []);
  await screen.press('return');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('remove-opened-file'), [['/n/gone.md']]);
  // Ticked it is only said, and with none left nothing opens.
  await screen.press('escape');
  await toRow(screen, 'gone');
  await screen.press('space', 'return');
  assert.match(notice(screen) ?? '', /gone\.md is no longer on the computer/);
  assert.equal(screen.place().viewId, 'files.listed');
});

const missing = (filePath: string) => entry(filePath, { exists: false });

test('a pinned file that is gone is offered to be unpinned, or taken off the list', async () => {
  const link = engine({ 'list-drafts': [{ filePath: '/n/both.md', exists: false, unreachable: false }], 'draft-get': { content: 'x', base: 'y' } });
  link.answer('get-opened-files', { opened: [missing('/n/both.md')], pinned: [missing('/n/both.md'), missing('/n/only.md')], pinnedProjects: [] });
  const screen = await open(link);
  // Above "Pinned" stands the file with unsaved changes, which opens though it is gone.
  await to(screen, 3);
  await screen.press('return');
  assert.match(textOfDialog(screen), /It is pinned\. Are you sure you want to remove it from the list\?$/);
  await answer(screen, true);
  assert.deepEqual(link.callsOf('remove-opened-file'), [['/n/both.md']]);
  await to(screen, 4);
  await screen.press('return');
  assert.match(textOfDialog(screen), /Unpin it\?$/);
  await answer(screen, true);
  assert.deepEqual(link.callsOf('set-file-pinned'), [['/n/only.md', false]]);
  // Under "Opened" its tabs are closed with it.
  await to(screen, 6);
  await screen.press('return');
  await answer(screen, true);
  assert.equal(link.callsOf('remove-opened-file').length, 2);
  // Unsaved changes in its tab are asked about, and Cancel leaves it all as it is.
  await screen.run(() => screen.hosts.stores.preferences.set(EDITOR_TABS, { listed: [tab('/n/both.md')] }));
  await to(screen, 6);
  await screen.press('return');
  await answer(screen, true);
  assert.equal(titleOfDialog(screen), 'Do you want to save the changes you made to both.md?');
  await answer(screen, 'cancel');
  assert.equal(link.callsOf('remove-opened-file').length, 2);
});

test('Close takes a file’s tabs in every editor with it, after the question of unsaved changes', async () => {
  const link = engine({ 'list-drafts': [{ filePath: '/n/a.md', exists: true, unreachable: false }], 'draft-get': { content: 'x', base: 'y' }, 'draft-remove': { ok: true } });
  const screen = await open(link);
  const { preferences } = screen.hosts.stores;
  const tabbed = (): string[] =>
    Object.values(preferences.get(EDITOR_TABS))
      .flat()
      .map((one) => one.path);
  await screen.run(() => preferences.set(EDITOR_TABS, { listed: [tab('/n/a.md')], 'project:p1': [tab('/n/a.md'), tab('/work/harbor/tab.ts', 2)] }));
  // "Opened files": every open one has "Close". a.md, open in the project's editor, stands pinned in the project.
  await screen.press('f', 'f');
  await to(screen, 5);
  await screen.press('.');
  await answer(screen, 'close');
  assert.equal(titleOfDialog(screen), 'Do you want to save the changes you made to a.md?');
  await answer(screen, 'cancel');
  assert.equal(tabbed().length, 3);
  await screen.press('.');
  await answer(screen, 'close');
  await answer(screen, 'discard');
  assert.deepEqual(tabbed(), ['/work/harbor/tab.ts']);
  assert.equal(titleOfDialog(screen), 'Remove from list?');
  await answer(screen, false);
  // With its tabs gone it is pinned under no project.
  await to(screen, 3);
  await screen.press('delete');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('remove-opened-file'), [['/n/a.md']]);
  // One that is listed for its tab alone is read as any file of the computer, those opened with it too.
  await toRow(screen, 'tab.ts');
  await screen.press('space');
  await toRow(screen, 'b.md');
  await screen.press('space', 'return');
  const asked = screen.place().target.focusOn;
  assert.equal(asked?.['panel'], '1');
  assert.match(asked['also'] ?? '', /tab\.ts/);
  // It is pinned as the window pins it, and closing it is all there is to do.
  await toRow(screen, 'tab.ts');
  await screen.press('p');
  assert.deepEqual(link.callsOf('set-file-pinned'), [['/work/harbor/tab.ts', true]]);
  await screen.press('.');
  await answer(screen, 'close');
  assert.deepEqual(tabbed(), []);
  assert.equal(link.callsOf('remove-opened-file').length, 1);
});

test('a path is added to the list and opened, from the list and from the palette', async () => {
  const link = engine();
  const screen = await open(link);
  await screen.press('a');
  await answer(screen, '/x/y.md');
  assert.deepEqual(link.callsOf('add-opened-files'), [[['/x/y.md']]]);
  assert.deepEqual(screen.place(), { viewId: 'files.listed-editor', target: { focusOn: { filePath: '/x/y.md' } } });
  await screen.press('a');
  await answer(screen, null);
  assert.equal(link.callsOf('add-opened-files').length, 1);
  const hosts = createHosts(engine(), 'files.listed', {});
  const data = { projects: [], folders: [], live: {}, notices: { ready: new Set<string>(), attention: new Set<string>() }, confirmations: [], loading: false, error: null, reload: () => undefined };
  const front = await renderInShell(createElement(FilesFront, { target: {}, data }), hosts);
  await front.run(() =>
    hosts.stores.commands.offered
      .get()
      .flat()
      .find((one) => one.id === 'open-file-path')
      ?.run(),
  );
  await answer(front, '/x/y.md');
  assert.equal(front.place().viewId, 'files.listed-editor');
  await front.destroy();
});

test('a pinned file of a project is no opened one, and a group that is not pinned can be', async () => {
  const link = engine();
  link.answer('get-opened-files', { ...OPENED, opened: [entry('/n/lost.md', { exists: false, unreachable: true })] });
  const screen = await open(link);
  await screen.rightClick('p.md');
  assert.equal(titleOfDialog(screen), '/work/harbor/p.md');
  await answer(screen, null);
  await screen.rightClick('lost.md');
  await answer(screen, null);
  await screen.rightClick('agents');
  await answer(screen, 'pin');
  assert.deepEqual(link.callsOf('set-files-project-pinned'), [['f1', true]]);
  await screen.press('return', 'shift+up');
  assert.equal(link.callsOf('move-pinned-files-project').length, 0);
});

test('a file with an editor’s tab is listed too, and opens as any file of the computer', async () => {
  const screen = await renderView(listed, {}, engine(), { width: 120, height: 40 });
  await screen.run(() =>
    screen.hosts.stores.preferences.kept.set((was) => ({
      ...was,
      editorTabs: {
        'project:p1': [{ path: '/work/harbor/tab.ts', used: 1 }],
        listed: [{ path: '/n/new.md', untitled: true, used: 1 }],
      },
    })),
  );
  assert.match(await screen.frame(), /tab\.ts/);
  assert.doesNotMatch(await screen.frame(), /new\.md/);
  await screen.press('/');
  await screen.type('tab.ts');
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'files.listed-editor', target: { focusOn: { filePath: '/work/harbor/tab.ts', panel: '1' } } });
});

test('the menu of a file that is gone does not open it', async () => {
  const screen = await open(engine());
  await toRow(screen, 'gone');
  await screen.press('.');
  const asked = screen.hosts.dialogs.asked.get()[0];
  assert.equal(asked?.kind === 'pick' && asked.choices.find((choice) => choice.id === 'open')?.disabled, true);
  await answer(screen, null);
});
