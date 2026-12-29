// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Committing, staging hunks and lines, and editing a file from the Changes view.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Answers } from '../support/fake-link';
import { change, DIFF, keys, open, repository, type Opened } from './git-fixtures';

const answers = (extra: Answers = {}, repo = repository()): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repo] },
  'get-project-git-diff': { ok: true, diff: DIFF, diffId: 'd1' },
  'stage-project-git-lines': { ok: true },
  'commit-project-git-staged': { ok: true, hash: 'b'.repeat(40) },
  'get-project-git-commit-message': { ok: true, message: 'Fix the build' },
  'read-project-git-edit-file': { ok: true, content: 'old', base: 'old', version: 'v1' },
  'save-project-git-edit-file': { ok: true, version: 'v2' },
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
  await keys(opened, 'down', 'down', 'down', 'down', 'down', 'down', 'down');
  assert.match(await keys(opened, 'return'), /The file changed/);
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
  const opened = await view({ 'save-project-git-edit-file': () => (++saves === 1 ? { ok: false, code: 'CHANGED', error: 'changed' } : { ok: true, version: 'v3' }) });
  await toFile(opened);
  assert.match(await keys(opened, 'e'), /old/);
  await opened.type('new ');
  assert.match(await keys(opened, 'ctrl+s'), /The file changed/);
  assert.match(await keys(opened, 'y'), /Saved/);
  assert.equal(last(opened, 'save-project-git-edit-file').length, 2);
  await opened.destroy();
});

test('leaving an edit asks only when something was written', async () => {
  const opened = await view({ 'save-project-git-edit-file': { ok: false, error: 'read only' } });
  await toFile(opened);
  await keys(opened, 'e', 'escape');
  await keys(opened, 'e');
  await opened.type('x');
  assert.match(await keys(opened, 'ctrl+s'), /read only/);
  assert.match(await keys(opened, 'escape'), /Discard your edits/);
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
