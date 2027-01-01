// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// While a commit runs: what its hooks print, and esc that stops git and them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Answers } from '../support/fake-link';
import { keys, open, repository, type Opened } from './git-fixtures';

const answers = (extra: Answers = {}): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repository()] },
  'get-project-git-diff': { ok: true, diff: '', diffId: 'd'.repeat(40) },
  'commit-project-git-staged': () => new Promise(() => undefined),
  'cancel-git-graph-action': null,
  ...extra,
});

async function committing(extra: Answers = {}, repo = repository()): Promise<Opened> {
  const opened = await open('git.changes', answers({ 'get-project-git-info': { repositories: [repo] }, ...extra }));
  await keys(opened, 'c');
  await opened.type('message');
  await keys(opened, 'ctrl+s');
  return opened;
}

test('shows the last lines of the hooks of its repository, and stops them with esc or x', async () => {
  const opened = await committing();
  await opened.run(() => {
    const told = (folderPath: string, actionId: string, text: string): void => opened.link.emit('git-graph-action-progress', { folderPath, actionId, text });
    for (let line = 1; line <= 10; line += 1) told('/work/app', 'commitStaged', `line ${line}.`);
    told('/elsewhere', 'commitStaged', 'other folder');
    told('/work/app', 'fetchAllRemotes', 'other action');
    opened.link.emit('git-graph-action-progress');
    opened.link.emit('git-graph-repo-changed', '/work/app');
  });
  const screen = await opened.see();
  assert.match(screen, /line 10\./);
  assert.doesNotMatch(screen, /line 2\.|other folder|other action/);
  assert.match(screen, /esc stops git and its hooks/);
  await keys(opened, 'escape', 'x');
  assert.deepEqual(
    opened.link.callsOf('cancel-git-graph-action').map((call) => call.slice(1)),
    [
      ['/work/app', 'commitStaged'],
      ['/work/app', 'commitStaged'],
    ],
  );
  await opened.destroy();
});

test('a stop the computer refuses is said, and a cancelled commit says so', async () => {
  let fail: ((value: unknown) => void) | undefined;
  const opened = await committing({ 'commit-project-git-staged': () => new Promise((resolve) => (fail = resolve)), 'cancel-git-graph-action': () => Promise.reject(new Error('too late')) });
  assert.match(await keys(opened, 'escape'), /too late/);
  await opened.run(() => fail?.({ error: 'git-graph: "commitStaged" was cancelled' }));
  assert.match(await opened.see(), /The commit was cancelled\./);
  await opened.destroy();
});

test('a detached HEAD is warned of, and the commit says it is on no branch', async () => {
  const opened = await committing({ 'commit-project-git-staged': { ok: true, hash: 'c'.repeat(40) } }, repository({ path: '/work/loose', detached: true }));
  assert.match(await opened.see(), /Committed cccccccc \(detached HEAD\): message/);
  await keys(opened, 'c');
  assert.match(await opened.see(), /HEAD is detached: this commit will be on no branch/);
  await opened.destroy();
});

test('what a commit that did not go through said stays in the panel, to be scrolled; the notice says its last lines', async () => {
  const said = Array.from({ length: 60 }, (_, at) => `hook line ${at + 1}.`).join('\n');
  let fail: ((value: unknown) => void) | undefined;
  const opened = await committing({ 'commit-project-git-staged': () => new Promise((resolve) => (fail = resolve)) });
  await opened.run(() => fail?.({ error: `\u001b[31m${said}\u001b[0m\n\nerror: the hook failed.\n` }));
  await opened.see();
  assert.equal(opened.hosts.dialogs.notice.get()?.text, 'hook line 58.\nhook line 59.\nhook line 60.\nerror: the hook failed.');
  // The first key takes the notice away; the panel keeps all of it, from its start.
  const first = await keys(opened, 'pageup');
  assert.match(first, /hook line 1\./);
  assert.doesNotMatch(first, /error: the hook failed\./);
  for (let page = 0; page < 12; page += 1) await opened.press('pagedown');
  assert.match(await opened.see(), /error: the hook failed\./);
  // The next commit starts with none of it.
  await keys(opened, 'ctrl+s');
  assert.doesNotMatch(await opened.see(), /error: the hook failed\./);
  await opened.destroy();
});
