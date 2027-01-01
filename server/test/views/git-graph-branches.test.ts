// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The History view's other answers: no project, no history, one repository, a chooser left, and the menu of a stash,
// of a detached checkout and of the ticked commit.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { COALESCE_MS } from '../../src/views/git/repos';
import type { Answers } from '../support/fake-link';
import { commit, graphData, keys, open, repository, type Opened, hashOf } from './git-fixtures';

const answers = (extra: Answers = {}, repos = [repository()]): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: repos },
  'get-project-git-graph': graphData(),
  'get-git-graph-repo-config': { config: {} },
  'get-git-graph-global-preferences': {},
  'get-git-graph-remotes': { remotes: [{ name: 'origin' }] },
  'create-git-graph-archive': { ok: true },
  'get-git-graph-tag-details': { ok: true, tag: { tagger: '', email: null, date: null, message: '', commitHash: 'f'.repeat(40) } },
  ...extra,
});

const view = (extra: Answers = {}, repos = [repository()]): Promise<Opened> => open('git.graph', answers(extra, repos));

const two = [repository({ path: '/work/one' }), repository({ path: '/work/two' })];

/** Opens the History with the cursor on the row of a commit or a stash. */
const on = (name: string, extra: Answers = {}): Promise<Opened> => open('git.graph', answers(extra), { target: { projectId: `on-${name}`, focusOn: { commit: hashOf(name) } } });

/** Opens the menu of the row under the cursor and picks the entry whose title matches. */
async function choose(opened: Opened, title: string): Promise<string> {
  await keys(opened, '.');
  await opened.type(title);
  return keys(opened, 'return');
}

test('an answer with nothing in it shows no commits and no head', async () => {
  const opened = await view({ 'get-project-git-graph': () => undefined });
  const screen = await opened.see();
  assert.match(screen, /No commits/);
  assert.doesNotMatch(screen, /On main|Detached at/);
  await opened.destroy();
});

test('with no project the History asks nothing of the repositories', async () => {
  const opened = await open('git.graph', answers(), { target: {} });
  assert.match(await opened.see(), /No commits/);
  assert.equal(opened.link.callsOf('get-project-git-graph').length, 0);
  assert.equal(opened.link.callsOf('get-git-graph-repo-config').length, 0);
  await opened.destroy();
});

test('a history that cannot be read says so beside its repository', async () => {
  const opened = await view({ 'get-project-git-graph': () => Promise.reject(new Error('lost')) });
  assert.match(await opened.see(), /app: lost/);
  await opened.destroy();
});

test('opened for one repository, the History shows that one alone', async () => {
  const opened = await open('git.graph', answers({}, two), { target: { projectId: 'only', folder: '/work/two' } });
  const folders = opened.link.callsOf('get-project-git-graph').map((call) => call[1]);
  assert.deepEqual([...new Set(folders)], ['/work/two']);
  await opened.destroy();
});

test('leaving the chooser of repositories changes nothing', async () => {
  const opened = await view({}, two);
  const read = opened.link.callsOf('get-project-git-graph').length;
  assert.match(await keys(opened, 'o'), /Repositories shown/);
  assert.doesNotMatch(await keys(opened, 'escape'), /Repositories shown/);
  assert.equal(opened.link.callsOf('get-project-git-graph').length, read);
  await opened.destroy();
});

test('a view closed while a change waits to be read reads nothing more', async () => {
  const opened = await view();
  const read = opened.link.callsOf('get-project-git-graph').length;
  opened.link.emit('git-graph-repo-changed', '/work/app');
  await opened.destroy();
  await sleep(COALESCE_MS * 2);
  assert.equal(opened.link.callsOf('get-project-git-graph').length, read);
});

test('the archive of a branch is a tar when that is chosen', async () => {
  const opened = await on('merge');
  await choose(opened, 'main: Create Archive');
  await keys(opened, 'down', 'return');
  assert.deepEqual(opened.link.callsOf('create-git-graph-archive')[0]?.[2], { ref: 'main', refType: 'branch', suggestedName: 'main', format: 'tar' });
  await opened.destroy();
});

test('a tag with no tagger, date or message shows its commit alone', async () => {
  const opened = await on('merge');
  const details = await choose(opened, 'Tag v1: View Details');
  assert.match(details, /Commit: ffffffffff/);
  assert.doesNotMatch(details, /Tagger|Date:/);
  await keys(opened, 'return');
  await opened.destroy();
});

test('the menu of a stash has no tags, no archive and no hash to copy', async () => {
  const opened = await on('stash');
  const menu = await keys(opened, '.');
  assert.match(menu, /Apply Stash…/);
  assert.doesNotMatch(menu, /View Details|Create Archive|Copy Commit Hash/);
  await opened.destroy();
});

test('on a detached checkout with no remotes listed, a tag has nowhere to be pushed', async () => {
  const opened = await on('merge', { 'get-project-git-graph': graphData({ refs: null }), 'get-git-graph-remotes': {}, 'get-project-git-info': { repositories: [repository({ detached: true, head: '1234567' })] } });
  await keys(opened, '.');
  await opened.type('main: Checkout Branch');
  assert.match(await opened.see(), /main: Checkout Branch/);
  await keys(opened, 'escape', '.');
  await opened.type('Push Tag');
  assert.doesNotMatch(await opened.see(), /Tag v1: Push Tag/);
  await opened.destroy();
});

test('the ticked commit is not offered to be compared with itself', async () => {
  const opened = await on('main');
  const menu = await keys(opened, 'space', '.');
  assert.match(menu, /Unselect for Compare/);
  assert.doesNotMatch(menu, /Compare with/);
  await opened.destroy();
});

test('the ticked commit of one repository is not offered to another', async () => {
  const detached = graphData({ refs: null, uncommitted: null, stashes: [], commits: [commit('head', [], { isHead: true })] });
  const opened = await view({ 'get-project-git-graph': detached }, two);
  await keys(opened, 'o', 'down', 'return');
  const menu = await keys(opened, 'space', 'down', '.');
  assert.match(menu, /Select for Compare/);
  assert.doesNotMatch(menu, /Compare with/);
  await opened.destroy();
});
