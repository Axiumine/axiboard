// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A view is drawn anew when the user comes back to it: it shows what it showed, and a file gone meanwhile can be made again.
import { getTreeSitterClient } from '@opentui/core';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { ViewDefinition, ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/files/index';
import { VIEWS as SCHEDULES } from '../../../src/views/schedules/index';
import { VIEWS as SEARCH } from '../../../src/views/search/index';
import { VIEWS as TASKS } from '../../../src/views/tasks/index';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { answer, notice, pause, titleOfDialog, viewOf } from '../screen';
import { file, folder, PROJECT, TREE, V1, V2 } from '../fixtures';

after(() => getTreeSitterClient().destroy());

const P1: ViewTarget = { projectId: 'p1' };
const two = { projects: [{ ...PROJECT, folders: [{ path: '/work/lib', mode: 'in-place' }] }] };
const listings: Record<string, unknown[]> = { '/work/harbor:': [folder('src'), file('a.md')], '/work/harbor:src': [file('src/b.ts')], '/work/lib:': [file('lib.md')] };
const treeLink = () => createFakeLink({ 'get-project-tree': two, 'list-project-directory': (root: string, rel: string) => ({ ok: true, entries: listings[`${root}:${rel}`] }) });

const open = (definition: ViewDefinition, link: FakeLink, target: ViewTarget = P1) => renderView(definition, target, link, { width: 120, height: 40 });

test('the tree comes back with its folders open, its row and its root', async () => {
  const link = treeLink();
  const tree = viewOf(VIEWS, 'files.tree');
  const first = await open(tree, link);
  await first.press('right', 'down');
  await first.destroy();
  const again = await open(tree, link);
  assert.match(await again.frame(), /b\.ts/);
  await again.press('return');
  assert.deepEqual(again.place().target.focusOn, { path: 'src/b.ts' });
  await again.press(']');
  await again.destroy();
  const lib = await open(tree, link);
  assert.match(await lib.frame(), /lib\.md/);
  await lib.destroy();
  link.answer('get-project-tree', TREE);
  const detached = await open(tree, link);
  assert.match(await detached.frame(), /a\.md/);
  await detached.destroy();
});

test('a search comes back with what was written, and the file finder too', async () => {
  const found = { ok: true, files: [{ path: 'src/tide.ts', matches: [{ line: 1, column: 0, length: 4, text: 'tide', before: '', after: '' }] }], matchCount: 1, fileCount: 1 };
  const link = createFakeLink({ 'get-project-tree': TREE, 'search-project-files': found, 'list-recent-project-files': { ok: true, files: [] } }, { computer: { 'list-project-file-names': [] } });
  const text = viewOf(SEARCH, 'search.text');
  const first = await open(text, link);
  await first.type('tide');
  await pause(first);
  await first.destroy();
  const again = await open(text, link);
  await pause(again);
  assert.match(await again.frame(), /1 result in 1 file/);
  await again.destroy();
  const names = viewOf(SEARCH, 'search.files');
  const finder = await open(names, link);
  await finder.type('brief');
  await finder.destroy();
  const back = await open(names, link);
  assert.match(await back.frame(), /brief/);
  await back.destroy();
});

test('the tasks come back on the same row, and the schedules on the calendar', async () => {
  // It ran already, so enter opens its log and does not start it.
  const run = { projectPath: '/w', label: 'lint', state: 'failed', running: false, startedAt: 1, endedAt: 2, exitCode: 1, signal: null, error: null, stopRequested: false, output: '' };
  const tasks = { tasks: [{ label: 'build' }, { label: 'lint', run }], error: null, hasTaskFile: true };
  const day = { key: 'd1', start: Date.UTC(2026, 11, 1), day: 1, inMonth: true, today: true, runs: [] };
  const link = createFakeLink({ 'get-project-tree': TREE, 'list-project-tasks': tasks, 'list-schedules': [], 'get-schedule-calendar': { days: [day], skipped: 0 } });
  const list = viewOf(TASKS, 'tasks.list');
  const first = await open(list, link);
  await first.press('down', 'down');
  await first.destroy();
  const again = await open(list, link);
  await again.press('return');
  assert.deepEqual(again.place().target.focusOn, { label: 'lint' });
  await again.destroy();
  const schedules = viewOf(SCHEDULES, 'schedules.project');
  const month = await open(schedules, link);
  await month.press('c');
  await month.destroy();
  const calendar = await open(schedules, link);
  assert.match(await calendar.frame(), /Nothing planned/);
  await calendar.destroy();
});

const editor = viewOf(VIEWS, 'files.editor');
const notes: ViewTarget = { projectId: 'p1', folder: '/w', focusOn: { path: 'notes.txt' } };
const text = { ok: true, previewType: 'text', content: 'old', version: V1 };

test('the title of the editor is one line, with the path inside the folder', async () => {
  const screen = await renderView(editor, notes, createFakeLink({ 'read-project-file': text }), { width: 60 });
  await screen.type('X');
  assert.match(await screen.frame(), /● Not saved {2}notes\.txt/);
  assert.doesNotMatch(await screen.frame(), /\/w\/notes/);
  await screen.destroy();
});

test('a file removed meanwhile is created again, only after a yes', async () => {
  let gone = false;
  const link = createFakeLink({
    'read-project-file': () => (gone ? { ok: false, code: 'ENOENT' } : text),
    'save-project-file': () => (gone ? { ok: false, error: 'The file does not exist' } : { ok: true, version: V2 }),
    'create-project-entry': () => {
      gone = false;
      return { ok: true };
    },
  });
  const screen = await renderView(editor, notes, link, { width: 120 });
  await screen.type('X');
  gone = true;
  await screen.press('ctrl+s');
  assert.equal(titleOfDialog(screen), 'The file is not there any more');
  await answer(screen, false);
  assert.equal(notice(screen), 'The file does not exist');
  await screen.press('ctrl+s');
  await answer(screen, true);
  assert.equal(notice(screen), 'Saved');
  assert.equal(link.callsOf('create-project-entry').length, 1);
  assert.equal(link.callsOf('save-project-file').at(-1)?.[2], 'Xold');
  await screen.destroy();
});

test('a save that fails says why, also when the file cannot be looked for', async () => {
  let lost = false;
  const link = createFakeLink({
    'read-project-file': () => (lost ? Promise.reject(new Error('lost')) : text),
    'save-project-file': { ok: false, error: 'The disk is full' },
  });
  const screen = await renderView(editor, notes, link, { width: 120 });
  await screen.type('X');
  lost = true;
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'The disk is full');
  await screen.destroy();
  const listed = createFakeLink({ 'read-listed-file': text, 'save-listed-file': { ok: false, error: 'Read only' } });
  const other = await renderView(viewOf(VIEWS, 'files.listed-editor'), { focusOn: { filePath: '/w/a.md' } }, listed, { width: 120 });
  // Markdown opens as its preview: ctrl+t goes to the text.
  await other.press('ctrl+t');
  await other.type('X');
  await other.press('ctrl+s');
  assert.equal(notice(other), 'Read only');
  await other.destroy();
});
