// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository's own Git Graph settings, asked about once, and a whole file at a revision.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Answers } from '../support/fake-link';
import { commit, graphData, keys, open, repository, type Opened } from './git-fixtures';

const FILE = JSON.stringify({ customDisplayName: 'Shop', signCommits: true });

const DETAIL = {
  ok: true,
  commit: { ...commit('merge', ['main']), committerName: 'Ann', committerEmail: 'ann@example.com', body: '' },
  files: [
    { path: 'kept.ts', oldPath: null, status: 'modified', insertions: 1, deletions: 0 },
    { path: 'gone.ts', oldPath: null, status: 'deleted', insertions: 0, deletions: 1 },
  ],
};

const answers = (folder: string, extra: Answers = {}): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repository({ path: folder })] },
  'get-project-git-graph': graphData(),
  'get-git-graph-repo-config': { config: { trustedExternalConfig: false } },
  'read-project-file': { ok: true, content: FILE },
  'trust-git-graph-repo-config': { ok: true },
  'get-git-graph-commit-detail': DETAIL,
  'get-git-graph-file-diff-between': { oldContent: 'a\n', newContent: 'b\n' },
  'get-git-graph-file-at-revision': { ok: true, content: 'const whole = 1;\n' },
  ...extra,
});

const view = (folder: string, extra: Answers = {}, options = {}): Promise<Opened> => open('git.graph', answers(folder, extra), options);

const trusted = (opened: Opened): unknown[] => opened.link.callsOf('trust-git-graph-repo-config').map((call) => call[2]);

test('asks before the settings a repository shares are applied, and keeps a yes', async () => {
  const opened = await view('/work/trust-yes');
  const asked = await opened.see();
  assert.match(asked, /Repository-Defined Settings/);
  assert.match(asked, /Display name: Shop/);
  await keys(opened, 'y');
  // It lets the repository's settings in: one letter does not.
  assert.deepEqual(trusted(opened), []);
  await keys(opened, 'return');
  assert.deepEqual(trusted(opened), [true]);
  assert.equal(opened.link.callsOf('get-project-git-graph').length, 2);
  await opened.destroy();
});

test('keeps a no, and asks no more about that repository', async () => {
  const opened = await view('/work/trust-no');
  await keys(opened, 'n');
  assert.deepEqual(trusted(opened), [false]);
  await opened.destroy();
  const again = await view('/work/trust-no');
  assert.doesNotMatch(await again.see(), /Repository-Defined/);
  await again.destroy();
});

test('asks nothing with no file, one that cannot be read, a trusted repository or an engine that cannot', async () => {
  const cases: [string, Answers, object][] = [
    ['/work/no-file', { 'read-project-file': { ok: false, error: 'no such file' } }, {}],
    ['/work/bad-file', { 'read-project-file': { ok: true, content: '{' } }, {}],
    ['/work/nothing', { 'read-project-file': { ok: true, content: '{}' } }, {}],
    ['/work/done', { 'get-git-graph-repo-config': { config: { trustedExternalConfig: true } } }, {}],
    ['/work/cannot', {}, { missing: ['trust-git-graph-repo-config'] }],
  ];
  for (const [folder, extra, options] of cases) {
    const opened = await view(folder, extra, options);
    assert.doesNotMatch(await opened.see(), /Repository-Defined/);
    assert.deepEqual(trusted(opened), []);
    await opened.destroy();
  }
});

test('a refusal to keep the answer is said', async () => {
  const opened = await view('/work/trust-refused', { 'trust-git-graph-repo-config': { error: 'read only' } });
  assert.match(await keys(opened, 'y', 'return'), /read only/);
  await opened.destroy();
});

test('shows a whole file at the commit, and a deleted one as it was before', async () => {
  const opened = await view('/work/whole', { 'get-git-graph-repo-config': { config: { trustedExternalConfig: true } } });
  await keys(opened, 'down', 'down', 'return');
  assert.match(await keys(opened, 'o'), /const whole = 1;/);
  // The list is in the tree's order, so the deleted file comes first.
  assert.equal(opened.link.callsOf('get-git-graph-file-at-revision')[0]?.[2], DETAIL.commit.parents[0]);
  await keys(opened, 'down');
  assert.equal(opened.link.callsOf('get-git-graph-file-at-revision').at(-1)?.[2], DETAIL.commit.hash);
  assert.doesNotMatch(await keys(opened, 'o'), /const whole/);
  await opened.destroy();
});

test('the working tree has no whole file, and an older engine offers none', async () => {
  const same = { config: { trustedExternalConfig: true } };
  const compared = { ok: true, files: [{ path: 'kept.ts', oldPath: null, status: 'modified', insertions: 1, deletions: 0 }] };
  const opened = await view('/work/tree', { 'get-git-graph-repo-config': same, 'get-git-graph-compare-detail': compared });
  await keys(opened, 'space', 'down', 'down', 'space', 'c', 'return', 'o');
  assert.equal(opened.link.callsOf('get-git-graph-file-at-revision').length, 0);
  await opened.destroy();
  const older = await view('/work/older', { 'get-git-graph-repo-config': same }, { missing: ['get-git-graph-file-at-revision'] });
  await keys(older, 'down', 'down', 'return', 'o');
  assert.equal(older.link.callsOf('get-git-graph-file-at-revision').length, 0);
  await older.destroy();
});
