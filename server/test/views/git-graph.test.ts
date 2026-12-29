// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The History view: the graph, its search, a commit opened, commits compared, and the repositories shown.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Answers } from '../support/fake-link';
import { commit, graphData, keys, open, repository, type Opened, hashOf } from './git-fixtures';

const DETAIL = {
  ok: true,
  commit: { ...commit('merge', ['main', 'feat']), committerName: 'Bo', committerEmail: 'bo@example.com', commitDate: '2026-12-02T10:00:00Z', body: 'Why it was done' },
  files: [
    { path: 'src/a.ts', oldPath: null, status: 'modified', insertions: 2, deletions: 1 },
    { path: 'src/b.ts', oldPath: 'src/old.ts', status: 'renamed', insertions: 0, deletions: 0 },
  ],
};

const answers = (extra: Answers = {}, repos = [repository()]): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: repos },
  'get-project-git-graph': graphData(),
  'get-git-graph-repo-config': { config: {} },
  'get-git-graph-global-preferences': { preferences: { graphColours: ['#ff0000', '#00ff00'] } },
  'get-git-graph-remotes': { remotes: [{ name: 'origin' }] },
  'get-git-graph-commit-detail': DETAIL,
  'get-git-graph-compare-detail': { ok: true, files: [{ path: 'src/a.ts', oldPath: null, status: 'modified', insertions: 1, deletions: 0 }] },
  'get-git-graph-file-diff-between': { oldContent: 'a\nb\n', newContent: 'a\nc\n' },
  ...extra,
});

/** Whether the cursor's line holds the text. */
const cursorOn = (screen: string, text: string): boolean => screen.split('\n').some((line) => line.includes('›') && line.includes(text));

const view = (extra: Answers = {}, repos = [repository()], options = {}): Promise<Opened> => open('git.graph', answers(extra, repos), options);

test('draws the graph with the branches, tags and uncommitted changes', async () => {
  const opened = await view();
  const screen = await opened.see();
  assert.match(screen, /On main/);
  assert.match(screen, /Uncommitted Changes \(3\)/);
  assert.match(screen, /\[main\] \[origin\/main\] <v1> commit merge/);
  assert.match(screen, /●─/);
  assert.match(screen, /○/);
  assert.match(screen, /◆/);
  await opened.destroy();
});

test('the uncommitted changes open in Changes, not as a commit', async () => {
  const opened = await view();
  await keys(opened, 'return');
  assert.equal(opened.place().viewId, 'git.changes');
  assert.equal(opened.place().target.folder, '/work/app');
  assert.equal(opened.link.callsOf('get-git-graph-commit-detail').length, 0);
  await opened.destroy();
});

test('searches the history, showing each found row with its mark', async () => {
  const opened = await view();
  await keys(opened, '/');
  await opened.type('root');
  const found = await opened.see();
  assert.match(found, /commit root/);
  assert.doesNotMatch(found, /commit feat/);
  await opened.type('zzz');
  assert.match(await opened.see(), /Nothing matches/);
  await opened.destroy();
});

test('opens a commit with its files and their diffs, and comes back where it was', async () => {
  const opened = await view();
  const details = await keys(opened, 'down', 'down', 'return');
  assert.match(details, /Why it was done/);
  assert.match(details, /committed/);
  assert.match(details, /src\/old\.ts → src\/b\.ts/);
  assert.match(details, /\+2 −1/);
  await keys(opened, 'return');
  assert.match(await keys(opened, 'v', 'right', 'left'), /src\/a\.ts/);
  await keys(opened, 'escape');
  assert.equal(cursorOn(await keys(opened, 'escape'), 'commit merge'), true);
  await opened.destroy();
});

test('a root commit and a commit that cannot be read', async () => {
  const root = await view({ 'get-git-graph-commit-detail': { ok: true, commit: { ...DETAIL.commit, parents: [], body: '' } } });
  assert.match(await keys(root, 'down', 'down', 'return'), /none \(root commit\)/);
  assert.match(await root.see(), /No files changed/);
  await root.destroy();
  const failed = await view({ 'get-git-graph-commit-detail': { ok: false } });
  assert.match(await keys(failed, 'down', 'return'), /Could not load the details/);
  assert.match(await keys(failed, 'escape'), /commit root/);
  await failed.destroy();
});

test('compares ticked commits step by step, and opens the diffs of a step', async () => {
  const opened = await view();
  assert.match(await keys(opened, 'c'), /Select two commits/);
  await keys(opened, 'down', 'down', 'space', 'down', 'space', 'down', 'space');
  const compared = await keys(opened, 'c');
  assert.match(compared, /Compare /);
  assert.match(compared, /src\/a\.ts/);
  await keys(opened, 'right', 'left', 'left');
  const files = await keys(opened, 'return');
  assert.match(files, /a\n|1 +a/);
  await keys(opened, 'escape');
  assert.match(await keys(opened, 'escape'), /commit root/);
  await keys(opened, 'escape');
  assert.match(await keys(opened, 'c'), /Select two commits/);
  await opened.destroy();
});

test('compares up to four commits, the working tree too', async () => {
  const opened = await view();
  await keys(opened, 'space', 'down', 'down', 'space', 'down', 'space', 'down', 'space', 'down', 'space');
  assert.match(await keys(opened, 'c'), /Compare up to 4/);
  await keys(opened, 'space', 'c');
  assert.equal(opened.link.callsOf('get-git-graph-compare-detail').at(-1)?.[3], null);
  await opened.destroy();
});

test('a comparison that fails says so', async () => {
  const opened = await view({ 'get-git-graph-compare-detail': { error: 'bad revision' } });
  await keys(opened, 'down', 'down', 'space', 'down', 'space');
  assert.match(await keys(opened, 'c'), /bad revision/);
  await opened.destroy();
});

test('several repositories are merged, chosen and told apart', async () => {
  const repos = [repository({ path: '/work/one' }), repository({ path: '/work/two' })];
  const opened = await view({ 'get-project-git-graph': (_id: unknown, folder: unknown) => (folder === '/work/two' ? { error: 'broken' } : graphData()) }, repos);
  await keys(opened, 'o');
  assert.match(await opened.see(), /Repositories shown/);
  const both = await keys(opened, 'down', 'return');
  assert.match(both, /two: broken/);
  assert.match(both, /one: On main/);
  await keys(opened, 'o', 'escape');
  assert.match(await opened.see(), /two: broken/);
  await opened.destroy();
});

test('commits of two repositories are not compared', async () => {
  const repos = [repository({ path: '/work/one' }), repository({ path: '/work/two' })];
  const detached = graphData({ refs: null, uncommitted: null, stashes: [], commits: [commit('head', [], { isHead: true })] });
  const opened = await view({ 'get-project-git-graph': detached }, repos);
  await keys(opened, 'o', 'down', 'return');
  assert.ok((await opened.see()).includes(`Detached at ${hashOf('head').slice(0, 7)}`));
  await keys(opened, 'space', 'down', 'space');
  assert.match(await keys(opened, 'c'), /one repository/);
  await opened.destroy();
});

test('loads more at the end of the list and on asking', async () => {
  const opened = await view({ 'get-project-git-graph': graphData({ hasMore: true }) });
  await keys(opened, 'end');
  const limits = opened.link.callsOf('get-project-git-graph').map((call) => Number(/"limit":(\d+)/.exec(JSON.stringify(call[2]))?.[1]));
  assert.ok((limits.at(-1) ?? 0) > 300);
  const calls = limits.length;
  await keys(opened, 'shift+m');
  assert.equal(opened.link.callsOf('get-project-git-graph').length, calls + 1);
  await opened.destroy();
});

test('reads again when a repository changes, and on asking', async () => {
  const opened = await view();
  await opened.run(() => {
    opened.link.emit('git-graph-repo-changed', '/work/app');
    return sleep(200);
  });
  await keys(opened, 'r');
  assert.equal(opened.link.callsOf('get-project-git-graph').length, 3);
  await opened.destroy();
});

test('brings the cursor to the commit it was opened for', async () => {
  const opened = await view({}, [repository()], { target: { projectId: 'focus', focusOn: { commit: hashOf('root') } } });
  assert.equal(cursorOn(await opened.see(), 'commit root'), true);
  await opened.destroy();
});

test('an empty history, and an engine with no settings or preferences', async () => {
  const opened = await view({ 'get-project-git-graph': graphData({ commits: [], stashes: [], uncommitted: null }) }, [repository()], { missing: ['get-git-graph-repo-config', 'get-git-graph-global-preferences'] });
  assert.match(await opened.see(), /No commits/);
  await keys(opened, 'space', '.', 's');
  assert.equal(opened.link.callsOf('get-git-graph-repo-config').length, 0);
  await opened.destroy();
});

test('settings and preferences that cannot be read leave the defaults', async () => {
  const lost = (): Promise<never> => Promise.reject(new Error('lost'));
  const opened = await view({ 'get-git-graph-repo-config': lost, 'get-git-graph-global-preferences': lost });
  assert.match(await opened.see(), /commit merge/);
  await opened.destroy();
  const failed = await view({ 'get-project-git-graph': lost, 'get-project-git-info': { error: 'gone' } });
  assert.match(await failed.see(), /gone/);
  await failed.destroy();
});
