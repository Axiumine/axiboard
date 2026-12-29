// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Git settings on answers that leave things out: no project, no visibility of the remotes, no user and no preferences.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Answers } from '../support/fake-link';
import { keys, open, repository, type Opened } from './git-fixtures';

const answers = (): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repository()] },
  'get-git-graph-repo-config': { config: {} },
  'set-git-graph-repo-config': { ok: true },
  'get-git-graph-remotes': { remotes: [{ name: 'origin', url: 'https://example.com/r.git' }] },
  'get-git-graph-user-details': { details: {} },
  'get-git-graph-global-preferences': {},
});

const view = (): Promise<Opened> => open('git.settings', answers());

test('settings opened with no project ask nothing of the repositories', async () => {
  const opened = await open('git.settings', answers(), { target: {} });
  assert.match(await opened.see(), /No Git repository here/);
  assert.equal(opened.link.callsOf('get-project-git-info').length, 0);
  assert.equal(opened.link.callsOf('get-git-graph-repo-config').length, 0);
  await opened.destroy();
});

test('a remote nothing was said of is shown in the graph, and can be hidden', async () => {
  const opened = await view();
  assert.match(await keys(opened, 'ctrl+n'), /\[x\] origin/);
  await keys(opened, 'space');
  assert.deepEqual(opened.link.callsOf('set-git-graph-repo-config')[0]?.[2], { perRemoteVisibility: { origin: false } });
  await opened.destroy();
});

test('an email typed where no user is set is not left without asking', async () => {
  const opened = await view();
  await keys(opened, 'ctrl+n', 'ctrl+n', 'tab');
  await opened.type('x');
  assert.match(await keys(opened, 'ctrl+n'), /Not saved: the user details/);
  await keys(opened, 'y');
  await opened.destroy();
});

test('an answer with no preferences gives the form of the defaults', async () => {
  const opened = await view();
  assert.match(await keys(opened, 'ctrl+p'), /Date format/);
  await opened.destroy();
});
