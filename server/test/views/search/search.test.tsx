// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Search and replace across a folder, and files by name.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY_SEARCH } from '@axiboard/shared/file-search';
import { VIEWS } from '../../../src/views/search/index';
import { resultRow } from '../../../src/views/search/result-row';
import { replaceInFiles } from '../../../src/views/search/search-commands';
import { isRecord } from '../../../src/ui/record';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { answer, notice, pause, titleOfDialog, viewOf } from '../screen';
import { fakeDialogs, PROJECT, TREE } from '../fixtures';

const text = viewOf(VIEWS, 'search.text');
const names = viewOf(VIEWS, 'search.files');
const match = { line: 4, column: 0, length: 4, text: 'tide', before: '', after: ' table' };
const files = [{ path: 'src/tide.ts', matches: [match, { ...match, line: 9 }] }];
const found = { ok: true, files, matchCount: 2, fileCount: 1 };

test('a line of the results: a file, or a match with its replacement', () => {
  const file = { kind: 'file' as const, key: 'f', file: { path: 'src/tide.ts', matches: [match] }, collapsed: true };
  assert.deepEqual(resultRow(file, EMPTY_SEARCH, false), { title: 'tide.ts', detail: 'src (1)', mark: '▸', tone: 'accent' });
  assert.equal(resultRow({ ...file, collapsed: false }, EMPTY_SEARCH, false).mark, '▾');
  const row = { kind: 'match' as const, key: 'm', path: 'a', match };
  const form = { ...EMPTY_SEARCH, query: 'tide', replace: 'wave' };
  assert.equal(resultRow(row, form, false).title, '⟦tide⟧ table');
  assert.equal(resultRow(row, form, true).title, '⟦tide → wave⟧ table');
  assert.equal(resultRow(row, { ...form, replace: '' }, true).title, '⟦tide⟧ table');
});

const replacing = { root: '/w', form: { ...EMPTY_SEARCH, query: 'tide', replace: 'wave' }, files, scope: {} };

test('a replace asks first, in words that say where', async () => {
  const link = createFakeLink({ 'replace-in-project-files': { ok: true, replaced: 2, files: 1 } });
  const dialogs = fakeDialogs(false, true, true, true);
  assert.equal(await replaceInFiles({ link, dialogs }, { ...replacing, scope: { path: 'none' } }), false);
  assert.equal(await replaceInFiles({ link, dialogs }, replacing), false);
  assert.equal(await replaceInFiles({ link, dialogs }, { ...replacing, scope: { path: 'src/tide.ts' } }), true);
  assert.equal(await replaceInFiles({ link, dialogs }, { ...replacing, form: { ...replacing.form, replace: '' }, scope: { path: 'src/tide.ts', match } }), true);
  const asked = dialogs.asked.map((one) => (isRecord(one.asked) ? `${String(one.asked.title)} ${String(one.asked.text)}` : ''));
  assert.match(asked[0] ?? '', /^Replace 2 matches in 1 file\? “tide” becomes “wave” in every result shown\./);
  assert.match(asked[1] ?? '', /in src\/tide\.ts\./);
  assert.match(asked[2] ?? '', /^Replace 1 match in 1 file\? .*nothing \(it is deleted\) at src\/tide\.ts:4\./);
  assert.equal(dialogs.notices[0]?.text, 'Replaced 2 matches in 1 file');
  link.answer('replace-in-project-files', { ok: true, replaced: 1, files: 1, skipped: [{ path: 'b', reason: 'changed' }] });
  await replaceInFiles({ link, dialogs }, replacing);
  assert.equal(dialogs.notices.at(-1)?.kind, 'error');
  link.answer('replace-in-project-files', { ok: false, error: 'broken' });
  const last = fakeDialogs(true);
  assert.equal(await replaceInFiles({ link, dialogs: last }, replacing), true);
  assert.deepEqual(last.notices, [{ text: 'broken', kind: 'error' }]);
});

const searchLink = () =>
  createFakeLink({
    'get-project-tree': TREE,
    'search-project-files': found,
    'replace-in-project-files': { ok: true, replaced: 2, files: 1 },
  });

test('the search follows the typing; a result folds, leaves or opens in the editor', async () => {
  const screen = await renderView(text, { projectId: 'p1' }, searchLink(), { width: 120 });
  assert.match(await screen.frame(), /Type to search\./);
  await screen.type('tide');
  await pause(screen);
  assert.match(await screen.frame(), /2 results in 1 file/);
  await screen.press('return', 'down', 'return');
  assert.deepEqual(screen.place().target, { projectId: 'p1', folder: PROJECT.root, focusOn: { path: 'src/tide.ts', line: '4' } });
  await screen.press('delete');
  assert.match(await screen.frame(), /1 result in 1 file/);
  await screen.press('space', 'space', 'up', 'space');
  assert.doesNotMatch(await screen.frame(), /table/);
  await screen.press('return');
  assert.deepEqual(screen.place().target.focusOn, { path: 'src/tide.ts' });
  await screen.press('delete');
  assert.match(await screen.frame(), /No results/);
  await screen.press('space', 'delete', 'escape');
  await screen.destroy();
});

test('replace and the files to include have fields of their own', async () => {
  const link = searchLink();
  const screen = await renderView(text, { projectId: 'p1', focusOn: { query: 'tide' } }, link, { width: 120 });
  await pause(screen);
  await screen.press('ctrl+r');
  await screen.type('wave');
  await screen.press('ctrl+g');
  await screen.type('*.ts');
  await screen.press('tab', 'tab', 'shift+tab', 'shift+tab', 'escape');
  await pause(screen);
  assert.match(await screen.frame(), /⟦tide → wave⟧/);
  await screen.press('r');
  assert.equal(titleOfDialog(screen), 'Replace 2 matches in 1 file?');
  await answer(screen, true);
  assert.equal(notice(screen), 'Replaced 2 matches in 1 file');
  await screen.press('down', 'r');
  await answer(screen, false);
  await screen.press('shift+a');
  await answer(screen, false);
  await screen.press('alt+c', 'alt+w', 'alt+r', 'alt+p', 'ctrl+r', 'ctrl+g', 'ctrl+r', 'ctrl+g', 'ctrl+r', 'ctrl+g');
  await screen.click('[Aa]');
  assert.equal(link.callsOf('replace-in-project-files').length, 1);
  await screen.destroy();
});

test('a search that fails says why, and replace with no result does nothing', async () => {
  const link = createFakeLink({ 'get-project-tree': TREE, 'search-project-files': { ok: false, error: 'Invalid regular expression' } });
  const screen = await renderView(text, { projectId: 'p1' }, link, { width: 120 });
  await screen.type('(');
  await pause(screen);
  assert.match(await screen.frame(), /Invalid regular expression/);
  await screen.press('ctrl+r', 'escape', 'r', 'shift+a', 'escape');
  await screen.destroy();
});

const namesLink = () =>
  createFakeLink(
    {
      'get-project-tree': TREE,
      'list-recent-project-files': { ok: true, files: [{ name: 'brief.pdf', relativePath: 'brief.pdf' }] },
      'locate-file': (written: string) => (written === '/gone' ? { ok: false, error: 'This file is outside the folders of your projects' } : { ok: true, root: PROJECT.root, relativePath: 'docs', type: written === '/w/docs' ? 'directory' : 'file' }),
    },
    { computer: { 'list-project-file-names': [] } },
  );

test('the files added last show first, and a path that is not listed is looked for', async () => {
  const screen = await renderView(names, { projectId: 'p1' }, namesLink(), { width: 120 });
  assert.match(await screen.frame(), /Added last/);
  await screen.press('return');
  assert.deepEqual(screen.place().target.focusOn, { path: 'brief.pdf' });
  await screen.type('/w/docs');
  assert.match(await screen.frame(), /Enter looks for it on the computer/);
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'files.tree', target: { projectId: 'p1', folder: PROJECT.root, focusOn: { path: 'docs' } } });
  await screen.type('x');
  await screen.press('return');
  assert.equal(screen.place().viewId, 'files.editor');
  await screen.destroy();
  const outside = await renderView(names, { projectId: 'p1' }, namesLink(), { width: 120 });
  await outside.type('/gone');
  await outside.press('return');
  assert.match(notice(outside) ?? '', /outside the folders/);
  await outside.destroy();
});

test('a file is found by a part of its name and opened', async () => {
  const link = createFakeLink({ 'get-project-tree': TREE }, { computer: { 'list-project-file-names': [{ folder: PROJECT.root, files: ['src/tide.ts', 'README.md'] }] } });
  const screen = await renderView(names, { projectId: 'p1' }, link, { width: 120 });
  await screen.type('tid');
  assert.match(await screen.frame(), /src\/tide\.ts/);
  await screen.press('return');
  assert.deepEqual(screen.place().target, { projectId: 'p1', folder: PROJECT.root, focusOn: { path: 'src/tide.ts' } });
  await screen.type('zzz');
  assert.match(await screen.frame(), /No file matches\./);
  await screen.press('escape');
  assert.deepEqual(link.callsOf('list-project-file-names'), [[[PROJECT.root]]]);
  await screen.destroy();
  const none = await renderView(names, { projectId: 'p1' }, createFakeLink({ 'get-project-tree': { projects: [] } }));
  assert.match(await none.frame(), /This project is gone\./);
  await none.destroy();
});

test('right after a start the files are listed once the computer has read the projects, and not again after that', async () => {
  const link = createFakeLink({ 'get-project-tree': { projects: [] } }, { computer: { 'list-project-file-names': [{ folder: PROJECT.root, files: ['README.md'] }] } });
  const screen = await renderView(names, { projectId: 'p1' }, link, { width: 120 });
  assert.match(await screen.frame(), /This project is gone\./);
  link.answer('get-project-tree', TREE);
  await screen.run(() => link.emit('file-changed', PROJECT.root));
  await screen.run(() => link.emit('projects-changed', 'sessions'));
  await screen.type('READ');
  assert.match(await screen.frame(), /README\.md/);
  await screen.run(() => link.emit('projects-changed', 'sessions'));
  assert.equal(link.callsOf('list-project-file-names').length, 1);
  await screen.destroy();
});
