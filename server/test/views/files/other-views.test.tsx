// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Preload, the opened files and the timeline.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readEnv } from '../../../src/views/files/env-view';
import { VIEWS } from '../../../src/views/files/index';
import { listedRow } from '../../../src/views/files/listed-view';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { answer, notice, titleOfDialog, viewOf } from '../screen';
import { PROJECT, TREE } from '../fixtures';

const env = viewOf(VIEWS, 'files.env');
const listed = viewOf(VIEWS, 'files.listed');
const timeline = viewOf(VIEWS, 'files.timeline');

const envEntries = (exists: boolean) => ({
  ok: true,
  fileName: 'local.sh',
  entries: [
    { path: PROJECT.root, kind: 'project', exists, gitIgnored: false },
    { path: '/work/lib', kind: 'folder', exists: false, gitIgnored: null },
  ],
});
const envLink = () =>
  createFakeLink({
    'get-project-tree': { projects: [{ ...PROJECT, folders: [{ path: '/work/lib', mode: 'in-place' }] }] },
    'project-env-files': envEntries(true),
    'read-project-file': { ok: true, content: 'API_KEY=secret123' },
    'create-project-env-file': { ok: true },
    'exclude-project-env-file': { ok: false, error: 'No repository' },
  });

test('Preload hides the values until they are asked for', async () => {
  const link = envLink();
  const screen = await renderView(env, { projectId: 'p1' }, link, { width: 140, height: 40 });
  assert.match(await screen.frame(), /API_KEY=••••/);
  assert.doesNotMatch(await screen.frame(), /secret123/);
  await screen.press('v');
  assert.match(await screen.frame(), /secret123/);
  await screen.press('v');
  assert.doesNotMatch(await screen.frame(), /secret123/);
  await screen.press('e');
  assert.deepEqual(screen.place().target, { projectId: 'p1', folder: PROJECT.root, focusOn: { path: 'local.sh' } });
  await screen.press('return', 'i');
  assert.equal(notice(screen), 'No repository');
  await screen.destroy();
});

test('a folder without local.sh gets one, and it opens', async () => {
  const link = envLink();
  const screen = await renderView(env, { projectId: 'p1' }, link, { width: 140, height: 40 });
  await screen.press('down');
  assert.match(await screen.frame(), /No local\.sh yet/);
  await screen.press('return', 'n');
  assert.deepEqual(link.callsOf('create-project-env-file'), [['p1', '/work/lib']]);
  assert.equal(screen.place().viewId, 'files.editor');
  link.answer('exclude-project-env-file', { ok: true });
  await screen.press('up', 'i', 'shift+r');
  assert.equal(link.callsOf('exclude-project-env-file').length, 1);
  await screen.destroy();
});

test('a local.sh Git ignores has no warning', async () => {
  const link = envLink();
  link.answer('project-env-files', { ok: true, fileName: 'local.sh', entries: [{ path: PROJECT.root, kind: 'project', exists: true, gitIgnored: true }] });
  link.answer('read-project-file', { ok: true });
  const screen = await renderView(env, { projectId: 'p1' }, link, { width: 140, height: 40 });
  assert.doesNotMatch(await screen.frame(), /Not ignored/);
  await screen.destroy();
});

test('a project with no folder listed has nothing to show', async () => {
  const link = createFakeLink({ 'get-project-tree': TREE, 'project-env-files': { ok: true, fileName: 'local.sh', entries: [] } });
  assert.deepEqual(await readEnv(link, 'p1'), { fileName: 'local.sh', rows: [] });
  const screen = await renderView(env, { projectId: 'p1' }, createFakeLink({ 'get-project-tree': TREE, 'project-env-files': { ok: true, fileName: 'local.sh', entries: [] } }));
  await screen.press('v', 'n');
  assert.match(await screen.frame(), /No folders\./);
  await screen.destroy();
});

const openedAnswer = {
  opened: [
    { filePath: '/w/a.md', filename: 'a.md', displayPath: '/w', modified: null, exists: true, openedAt: 'x' },
    { filePath: '/w/gone.md', filename: 'gone.md', displayPath: '/w', modified: null, exists: false, openedAt: 'x' },
  ],
  pinned: [],
  pinnedProjects: [],
};

test('the opened files are opened, pinned and taken off the list', async () => {
  const link = createFakeLink({
    'get-opened-files': openedAnswer,
    'get-memories': { global: { files: [] }, projects: [] },
    'get-project-tree': TREE,
    'set-file-pinned': openedAnswer,
    'remove-opened-file': { ok: false, error: 'no' },
  });
  const screen = await renderView(listed, {}, link, { width: 120 });
  assert.match(await screen.frame(), /All files/);
  await screen.press('return', 'p', 'delete', 'down', 'return');
  assert.deepEqual(screen.place(), { viewId: 'files.listed-editor', target: { focusOn: { filePath: '/w/a.md' } } });
  await screen.press('p', 'delete');
  assert.deepEqual(link.callsOf('set-file-pinned'), [['/w/a.md', true]]);
  assert.equal(notice(screen), 'no');
  // One that is gone is not opened: the list offers to take it off.
  await screen.press('down', 'return');
  assert.equal(titleOfDialog(screen), 'The file is gone');
  await answer(screen, false);
  await screen.press('f', 'f', 'f', 'shift+r');
  assert.match(await screen.frame(), /All files/);
  await screen.destroy();
});

test('a listed row says when a file is gone or out of reach', () => {
  const row = (file: object) => listedRow({ key: 'k', file: { filePath: '/a', ...file }, pinned: true, opened: false });
  assert.deepEqual(row({ unreachable: true }), { title: '/a', detail: 'Cannot be reached now', mark: '★', tone: 'muted', indent: 2 });
  assert.equal(row({ exists: false, filename: 'a' }).detail, 'Gone');
  assert.equal(row({}).tone, undefined);
});

const commit = { hash: 'a'.repeat(40), shortHash: 'aaaaaaa', authorName: 'Ada', date: 0, subject: 'feat: tides', path: 'a.ts', oldPath: null };
const history = { ok: true, repoRoot: '/w', uncommitted: true, entries: [commit] };

test('the timeline shows what a commit changed, and copies its id', async () => {
  const link = createFakeLink({ 'get-file-timeline': history, 'get-file-timeline-diff': { ok: true, oldContent: 'old line\n', newContent: 'new line\n' } });
  const screen = await renderView(timeline, { projectId: 'p1', folder: '/w', focusOn: { path: 'a.ts' } }, link, { width: 120 });
  assert.match(await screen.frame(), /Uncommitted changes/);
  await screen.press('return', 'escape', 'y', 'down', 'y', 'return');
  assert.match(await screen.frame(), /new line/);
  await screen.press('escape');
  link.answer('get-file-timeline-diff', { ok: true });
  await screen.press('return');
  assert.match(await screen.frame(), /The text of the file did not change\./);
  await screen.destroy();
});

test('the timeline of a folder opens nothing; without a file it says what to do', async () => {
  const link = createFakeLink({ 'get-file-timeline': history });
  const screen = await renderView(timeline, { projectId: 'p1', folder: '/w', focusOn: { path: 'src', dir: '1' } }, link, { width: 120 });
  await screen.press('return');
  assert.doesNotMatch(await screen.frame(), /did not change/);
  await screen.destroy();
  const none = await renderView(timeline, { projectId: 'p1', folder: '/w' }, createFakeLink());
  assert.match(await none.frame(), /Choose a file in Files/);
  await none.destroy();
});

test('h shows how the files load, and h again the files', async () => {
  const screen = await renderView(env, { projectId: 'p1' }, envLink(), { width: 80, height: 22 });
  assert.match(await screen.frame(), /API_KEY=••••/);
  await screen.press('h');
  assert.match(await screen.frame(), /How the files load/);
  await screen.press('v', 'h');
  assert.match(await screen.frame(), /API_KEY=••••/);
  await screen.destroy();
});
