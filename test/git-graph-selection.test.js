// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the History's Branches dropdown changes in the graph: the commits a
// selection of branches and tags reaches, the labels it leaves on them, and
// the order its saves are kept in. On real repositories.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const service = require(srcPaths.file('git-graph-service'));
const realGit = require(srcPaths.file('git'));

// eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook of this repository
const runGit = (args, cwd) => spawnSync('git', args, { cwd, encoding: 'utf8' });
const withGit = { skip: runGit(['--version']).status !== 0 && 'git not installed' };

function gitIn(repo, ...args) {
  const r = runGit(args, repo);
  if (r.status !== 0) throw new Error(r.stderr || `git ${args[0]} failed`);
  return r.stdout.trim();
}

const commit = (repo, message) => gitIn(repo, 'commit', '-q', '--allow-empty', '-m', message);

/**
 * main: m1 (v1) - m2 - merge (v2), with "merged" (f1) merged into it; "open"
 * (o1) from the merge; "elsewhere" (r1) only on the remote; "loose" a tag on a
 * commit (t1) of no branch.
 */
function makeRepo() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gg-selection-'));
  gitIn(repo, 'init', '-q', '-b', 'main');
  for (const [key, value] of [
    ['user.email', 'test@example.com'],
    ['user.name', 'Test'],
    ['commit.gpgsign', 'false'],
    ['tag.gpgsign', 'false'],
  ])
    gitIn(repo, 'config', key, value);
  commit(repo, 'm1');
  gitIn(repo, 'tag', 'v1');
  gitIn(repo, 'switch', '-q', '-c', 'merged');
  commit(repo, 'f1');
  gitIn(repo, 'switch', '-q', 'main');
  commit(repo, 'm2');
  gitIn(repo, 'merge', '-q', '--no-ff', 'merged', '-m', 'merge');
  gitIn(repo, 'tag', 'v2');
  gitIn(repo, 'switch', '-q', '-c', 'open');
  commit(repo, 'o1');
  gitIn(repo, 'switch', '-q', '--detach', 'main');
  commit(repo, 't1');
  gitIn(repo, 'tag', 'loose');
  gitIn(repo, 'switch', '-q', '--detach', 'main');
  commit(repo, 'r1');
  gitIn(repo, 'update-ref', 'refs/remotes/origin/elsewhere', 'HEAD');
  gitIn(repo, 'update-ref', 'refs/remotes/origin/main', 'main');
  gitIn(repo, 'switch', '-q', 'main');
  return repo;
}

function setupService(git = realGit, { failWrites = 0 } = {}) {
  const rows = new Map();
  let failing = failWrites;
  service.init({
    db: {
      getSetting: (key) => (rows.has(key) ? structuredClone(rows.get(key)) : null),
      setSetting: (key, value) => {
        if (failing > 0) {
          failing -= 1;
          throw new Error('the disk is full');
        }
        rows.set(key, structuredClone(value));
      },
    },
    log: { info() {}, error() {} },
    send() {},
    git,
  });
}

/** The subjects the graph shows (sorted), and every label on them. */
async function graph(repo, opts) {
  const result = await service.getProjectGitGraph(repo, { limit: 50, showRemote: true, branches: 'all', tags: 'all', ...opts });
  const labels = result.commits.flatMap((c) => (c.refs ? [...c.refs.heads, ...c.refs.remotes.map((r) => `${r.remote}/${r.name}`), ...c.refs.tags] : []));
  return { subjects: result.commits.map((c) => c.subject).sort(), labels: labels.sort(), result };
}

async function withRepo(fn) {
  setupService();
  const repo = makeRepo();
  try {
    await fn(repo);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

const MAIN = ['f1', 'm1', 'm2', 'merge'];

test('everything selected: every commit and every label', withGit, () =>
  withRepo(async (repo) => {
    const { subjects, labels } = await graph(repo, {});
    assert.deepEqual(subjects, [...MAIN, 'o1', 'r1', 't1'].sort());
    assert.deepEqual(labels, ['loose', 'main', 'merged', 'open', 'origin/elsewhere', 'origin/main', 'v1', 'v2']);
  }),
);

test('a branch taken out loses its label, even when another branch still reaches its commits', withGit, () =>
  withRepo(async (repo) => {
    const { subjects, labels, result } = await graph(repo, { branches: ['main', 'open', 'origin/main'] });
    assert.deepEqual(subjects, [...MAIN, 'o1'].sort());
    assert.deepEqual(labels, ['main', 'open', 'origin/main', 'v1', 'v2']);
    assert.deepEqual(
      result.refs.heads.map((h) => h.name),
      ['main', 'merged', 'open'],
      'the dropdown still lists every branch',
    );
  }),
);

test('no branch selected: the tags, never picked one by one, do not bring the history back', withGit, () =>
  withRepo(async (repo) => {
    const { subjects, labels, result } = await graph(repo, { branches: [] });
    assert.deepEqual(subjects, []);
    assert.deepEqual(labels, []);
    assert.equal(result.refs.tags.length, 3, 'the dropdown still lists every tag');
  }),
);

test('no branch selected: the tags picked show what they reach', withGit, () =>
  withRepo(async (repo) => {
    const { subjects, labels } = await graph(repo, { branches: [], tags: ['v1'] });
    assert.deepEqual(subjects, ['m1']);
    assert.deepEqual(labels, ['v1']);
  }),
);

test('a tag taken out loses its label, and its commits when no branch has them', withGit, () =>
  withRepo(async (repo) => {
    const { subjects, labels } = await graph(repo, { tags: ['v1'] });
    assert.deepEqual(subjects, [...MAIN, 'o1', 'r1'].sort());
    assert.deepEqual(labels, ['main', 'merged', 'open', 'origin/elsewhere', 'origin/main', 'v1']);
  }),
);

test('Show Remote off: no remote commit and no remote label, also with remote branches in the selection', withGit, () =>
  withRepo(async (repo) => {
    const all = await graph(repo, { showRemote: false });
    assert.deepEqual(all.subjects, [...MAIN, 'o1', 't1'].sort());
    assert.deepEqual(all.labels, ['loose', 'main', 'merged', 'open', 'v1', 'v2']);
    const picked = await graph(repo, { showRemote: false, branches: ['merged', 'origin/elsewhere'] });
    assert.deepEqual(picked.subjects, ['f1', 'm1']);
    assert.deepEqual(picked.labels, ['merged', 'v1']);
  }),
);

test('a branch or tag of the selection that is gone does not empty the graph', withGit, () =>
  withRepo(async (repo) => {
    const { subjects } = await graph(repo, { branches: ['merged', 'deleted-after-its-merge'], tags: ['gone'] });
    assert.deepEqual(subjects, ['f1', 'm1']);
  }),
);

test('a branch with the name of a tag shows the branch', withGit, () =>
  withRepo(async (repo) => {
    gitIn(repo, 'tag', 'open', 'v1');
    const { subjects } = await graph(repo, { branches: ['open'], tags: [] });
    assert.deepEqual(subjects, [...MAIN, 'o1'].sort());
  }),
);

test('Load More goes on with the same selection', withGit, () =>
  withRepo(async (repo) => {
    const { subjects } = await graph(repo, { branches: ['merged', 'deleted-after-its-merge'], skip: 1, refsUnchanged: true });
    assert.deepEqual(subjects, ['m1']);
  }),
);

test('two changes saved one after the other: the last one stays, whichever git answers first', async () => {
  // The first question to git is the slowest: without an order, the first change would be written last.
  let delay = 60;
  setupService({
    ...realGit,
    rootCommitHashes: async () => {
      const wait = delay;
      delay = 0;
      await new Promise((resolve) => setTimeout(resolve, wait));
      return ['root'];
    },
  });
  const [, , read] = await Promise.all([service.setGitGraphRepoConfig('/repo', { branchDropdownSelection: ['main', 'open'], showTags: false }), service.setGitGraphRepoConfig('/repo', { branchDropdownSelection: ['main'] }), service.getGitGraphRepoConfig('/repo')]);
  assert.deepEqual(read.config.branchDropdownSelection, ['main'], 'a read asked for after a change has it');
  assert.equal(read.config.showTags, false, 'the second change did not drop the first one');
  const { config } = await service.getGitGraphRepoConfig('/repo');
  assert.deepEqual(config.branchDropdownSelection, ['main']);
});

test('a change that fails does not hold the next ones', async () => {
  setupService({ ...realGit, rootCommitHashes: async () => ['root'] }, { failWrites: 1 });
  const failed = service.setGitGraphRepoConfig('/repo', { showTags: false });
  const next = service.setGitGraphRepoConfig('/repo', { showTags: false });
  await assert.rejects(failed, /the disk is full/);
  assert.equal((await next).config.showTags, false);
});
