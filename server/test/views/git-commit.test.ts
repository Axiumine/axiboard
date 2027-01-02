// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Committing, staging hunks and lines, and editing a file from the Changes view.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { unsavedOf } from '../../src/ui/unsaved';
import { COALESCE_MS } from '../../src/views/git/repos';
import type { Answers } from '../support/fake-link';
import { change, DIFF, keys, open, repository, type Opened, DIFF_ID, hashOf, VERSION } from './git-fixtures';

const answers = (extra: Answers = {}, repo = repository()): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repo] },
  'get-project-git-diff': { ok: true, diff: DIFF, diffId: DIFF_ID },
  'stage-project-git-lines': { ok: true },
  'commit-project-git-staged': { ok: true, hash: 'b'.repeat(40) },
  'get-project-git-commit-message': { ok: true, message: 'Fix the build' },
  'read-project-git-edit-file': { ok: true, content: 'old', base: 'old', version: VERSION },
  'save-project-git-edit-file': { ok: true, version: '2'.repeat(40) },
  ...extra,
});

const view = (extra: Answers = {}, repo = repository(), options = {}): Promise<Opened> => open('git.changes', answers(extra, repo), options);

/** The cursor on the unstaged src/b.ts. */
const toFile = (opened: Opened): Promise<string> => keys(opened, 'down', 'down', 'down', 'down');

const last = (opened: Opened, method: Parameters<Opened['link']['callsOf']>[0]): unknown[] => [...(opened.link.callsOf(method).at(-1) ?? [])].slice(2);

test('commits what is staged with a written message', async () => {
  const opened = await view();
  assert.match(await keys(opened, 'c'), /1 staged file on main/);
  await keys(opened, 'ctrl+s');
  assert.equal(opened.link.callsOf('commit-project-git-staged').length, 0);
  assert.match(await keys(opened, 'ctrl+g'), /Fix the build/);
  assert.match(await keys(opened, 'ctrl+s'), /Committed bbbbbbbb/);
  assert.deepEqual(last(opened, 'commit-project-git-staged'), ['Fix the build', 'main']);
  await opened.destroy();
});

test('keeps what was written when the panel is left, and types in it', async () => {
  const opened = await view({ 'commit-project-git-staged': { ok: false, error: 'hook failed' } }, repository({ path: '/work/draft' }));
  await keys(opened, 'c');
  await opened.type('My message');
  assert.match(await keys(opened, 'ctrl+s'), /hook failed/);
  await keys(opened, 'escape');
  assert.match(await keys(opened, 'c'), /My message/);
  await opened.destroy();
});

test('says why no message could be written', async () => {
  for (const [answer, said] of [
    [{ ok: false, empty: true }, /Nothing is staged/],
    [{ ok: false, error: 'no rules' }, /no rules/],
    [{ ok: true }, /No message could be written/],
  ] as const) {
    const opened = await view({ 'get-project-git-commit-message': answer }, repository({ path: '/work/said', detached: true }));
    await keys(opened, 'c');
    assert.match(await keys(opened, 'ctrl+g'), said);
    await opened.destroy();
  }
});

test('a computer that cannot write messages offers none, and a lost call is said', async () => {
  const opened = await view({ 'commit-project-git-staged': () => Promise.reject(new Error('lost')) }, repository({ path: '/work/lost' }), { missing: ['get-project-git-commit-message'] });
  await keys(opened, 'c', 'ctrl+g');
  assert.equal(opened.link.callsOf('get-project-git-commit-message').length, 0);
  await opened.type('x');
  assert.match(await keys(opened, 'ctrl+s'), /lost/);
  await opened.destroy();
});

test('stages picked lines and hunks', async () => {
  const opened = await view();
  await toFile(opened);
  const lines = await keys(opened, 'l');
  assert.match(lines, /\[ \] -two/);
  await keys(opened, 'space');
  await keys(opened, 'down', 'down', 'down', 'down', 'down', 'space');
  assert.match(await opened.see(), /\[x\] -two/);
  await keys(opened, 'space', 'h');
  assert.match(await opened.see(), /\[x\] \+TWO/);
  assert.match(await keys(opened, 'return'), /Stage 2 lines: done/);
  assert.equal(last(opened, 'stage-project-git-lines')[0], 'src/b.ts');
  await opened.destroy();
});

test('stages the line under the cursor when none is picked, and says when the file changed meanwhile', async () => {
  const opened = await view({ 'stage-project-git-lines': { ok: false, code: 'STALE', error: 'The file changed' } });
  await toFile(opened);
  await keys(opened, 'l', 'return');
  assert.equal(opened.link.callsOf('stage-project-git-lines').length, 0);
  await keys(opened, 'down', 'down', 'down', 'down', 'down');
  assert.match(await keys(opened, 'return'), /The file changed/);
  await opened.destroy();
});

test('what was picked is dropped once the diff is another one', async () => {
  let reads = 0;
  const opened = await view({ 'get-project-git-diff': () => ({ ok: true, diff: DIFF, diffId: hashOf(`d${++reads}`) }) });
  await toFile(opened);
  assert.match(await keys(opened, 'l', 'down', 'down', 'down', 'down', 'down', 'space'), /\[x\] -two/);
  await opened.run(async () => {
    opened.link.emit('git-graph-repo-changed', '/work/app');
    await sleep(COALESCE_MS + 100);
  });
  assert.doesNotMatch(await opened.see(), /\[x\]/);
  // Staging reads the diff again: what is sent names the one that was on the screen.
  const shown = hashOf(`d${reads}`);
  await keys(opened, 'return');
  assert.deepEqual(last(opened, 'stage-project-git-lines').slice(-2), [shown, [5]]);
  await opened.destroy();
});

test('the editor stays on its file, and nothing replaces unsaved text without a yes', async () => {
  const opened = await view();
  await toFile(opened);
  await keys(opened, 'e');
  assert.deepEqual(unsavedOf(opened.hosts.unsaved), []);
  await opened.type('x');
  await opened.see();
  assert.deepEqual(unsavedOf(opened.hosts.unsaved), ['your edits of src/b.ts']);
  // The cursor of the list moves on: the editor stays.
  await opened.click('new.txt');
  assert.match(await opened.see(), /src\/b\.ts · /);
  // Committing would take the editor's place: it asks first.
  assert.match(await keys(opened, 'c'), /Leave without saving\?/);
  await keys(opened, 'n');
  assert.match(await opened.see(), /src\/b\.ts · /);
  assert.match(await keys(opened, 'c', 'y'), /1 staged file/);
  await opened.destroy();
});

test('each repository has its own commit message', async () => {
  const opened = await open('git.changes', answers({ 'get-project-git-info': { repositories: [repository({ path: '/work/first', changes: [change('a.ts', 'M ')] }), repository({ path: '/work/second', changes: [change('b.ts', 'M ')] })] } }));
  await keys(opened, 'c');
  await opened.type('for the first');
  await opened.click('b.ts');
  assert.doesNotMatch(await keys(opened, 'c'), /for the first/);
  await opened.destroy();
});

test('a binary file can only be staged whole, and escape goes back', async () => {
  const binary = 'diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n';
  const opened = await view({ 'get-project-git-diff': { ok: true, diff: binary } });
  await toFile(opened);
  assert.match(await keys(opened, 'l'), /binary file can only be staged whole/);
  await keys(opened, 'space', 'h', 'return');
  assert.equal(opened.link.callsOf('stage-project-git-lines').length, 0);
  assert.doesNotMatch(await keys(opened, 'escape'), /binary file can only be staged whole/);
  await opened.destroy();
});

test('edits a file and saves it, asking before a newer change is overwritten', async () => {
  let saves = 0;
  const opened = await view({ 'save-project-git-edit-file': () => (++saves === 1 ? { ok: false, code: 'CHANGED', error: 'changed' } : { ok: true, version: '3'.repeat(40) }) });
  await toFile(opened);
  assert.match(await keys(opened, 'e'), /old/);
  await opened.type('new ');
  assert.match(await keys(opened, 'ctrl+s'), /“b\.ts” changed on disk/);
  assert.match(await keys(opened, 'y'), /Saved/);
  assert.equal(last(opened, 'save-project-git-edit-file').length, 2);
  // As on the desktop, saving stays in edit mode, and saves again only what was typed since.
  assert.match(await keys(opened, 'ctrl+s'), /src\/b\.ts · /);
  assert.equal(opened.link.callsOf('save-project-git-edit-file').length, 2);
  assert.equal(opened.link.callsOf('get-project-git-info').length, 2);
  await opened.destroy();
});

test('a file whose lines end in CRLF keeps them', async () => {
  const opened = await view({ 'read-project-git-edit-file': { ok: true, content: 'one\r\ntwo\r\n', base: '', version: VERSION } });
  await toFile(opened);
  await keys(opened, 'e');
  await opened.type('x');
  await keys(opened, 'ctrl+s');
  const written = String(last(opened, 'save-project-git-edit-file')[1]);
  assert.match(written, /one\r\n/);
  assert.doesNotMatch(written, /[^\r]\n/);
  await opened.destroy();
});

test('leaving an edit asks only when something was written', async () => {
  const opened = await view({ 'save-project-git-edit-file': { ok: false, error: 'read only' } });
  await toFile(opened);
  await keys(opened, 'e', 'escape');
  await keys(opened, 'e');
  await opened.type('x');
  assert.match(await keys(opened, 'ctrl+s'), /read only/);
  assert.match(await keys(opened, 'escape'), /Discard your changes to “b\.ts”\?/);
  await keys(opened, 'n', 'escape', 'y');
  assert.match(await opened.see(), /TWO/);
  await opened.destroy();
});

test('a file that cannot be opened says so', async () => {
  const opened = await view({ 'read-project-git-edit-file': { error: 'too big' } });
  await toFile(opened);
  assert.match(await keys(opened, 'e'), /too big/);
  assert.match(await keys(opened, 'escape'), /TWO/);
  await opened.destroy();
});

test('a conflict offers no lines to stage', async () => {
  const opened = await view({}, repository({ changes: [change('c.ts', 'UU')] }));
  await keys(opened, 'down', 'down', 'l');
  assert.equal(opened.link.callsOf('stage-project-git-lines').length, 0);
  assert.match(await opened.see(), /Merge Changes/);
  await opened.destroy();
});

test('with nothing staged the box says how to stage in this repository, and the git init of the project folder is not over it', async () => {
  const info = { repositories: [repository({ path: '/work/other', changes: [change('src/b.ts', ' M')] })], projectFolder: { path: '/work/project', git: false } };
  const opened = await view({ 'get-project-git-info': info, 'init-project-folder-git': { ok: true } });
  assert.match(await opened.see(), /The project folder is not a Git repository/);
  const box = (await keys(opened, 'c')).replaceAll(/\s+/g, ' ');
  assert.match(box, /0 staged files on main/);
  assert.match(box, /Nothing is staged in .*other: esc goes to the list/);
  assert.doesNotMatch(box, /not a Git repository/);
  assert.match(await keys(opened, 'escape'), /The project folder is not a Git repository/);
  await opened.destroy();
  const clean = await view({}, repository({ path: '/work/clean', changes: [] }));
  assert.match((await keys(clean, 'c')).replaceAll(/\s+/g, ' '), /There is nothing to commit in .*clean: esc goes back\./);
  await clean.destroy();
});

test('a merge that changes no file is not said to have nothing to commit', async () => {
  const opened = await view({}, repository({ path: '/work/merged', changes: [], operation: 'merge' }));
  const box = (await keys(opened, 'c')).replaceAll(/\s+/g, ' ');
  assert.match(box, /0 staged files on main/);
  assert.doesNotMatch(box, /nothing to commit|Nothing is staged/);
  await opened.destroy();
});
