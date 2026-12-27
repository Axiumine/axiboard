// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a new worktree starts while the queue is on (merge-queue/start-point.ts), and what the project's managed block
// says then (brief.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { ownGitConfig, git, commit, makeRepo, memoryStore } = require('../testing/merge-queue-repo');
const { briefSection } = require('../src/main/merge-queue/brief');
const { saveSettings } = require('../src/main/merge-queue/settings');
const { startingFromTarget } = require('../src/main/merge-queue/start-point');

ownGitConfig();

function setUp(settings = {}) {
  const repo = makeRepo();
  const store = memoryStore();
  saveSettings(store, 'p', { enabled: true, repository: repo.root, landing: 'direct', strategy: 'merge', target: 'main', written: null, ...settings });
  const asked = [];
  const create = startingFromTarget(store, async (projectId, spec) => {
    asked.push(spec);
    return { ok: true };
  });
  return { repo, store, asked, create };
}

/** A commit that is on origin and not in the main checkout. */
function landElsewhere(repo) {
  const other = require('node:path').join(repo.base, 'other');
  git(repo.base, 'clone', '-q', repo.origin, other);
  commit(other, { 'b.txt': 'two\n' });
  git(other, 'push', '-q', 'origin', 'main');
  return git(other, 'rev-parse', 'HEAD').trim();
}

test('a new branch starts from the target as origin has it now', async () => {
  const { repo, asked, create } = setUp();
  const landed = landElsewhere(repo);
  const spec = { repoPath: repo.root, mode: 'new', branch: 'x', startPoint: ' ', attach: true };
  await create('p', spec);
  assert.deepEqual(asked, [{ ...spec, startPoint: 'origin/main' }]);
  assert.equal(git(repo.root, 'rev-parse', 'origin/main').trim(), landed);
});

test('the target of the repository is found when the settings name none, and a folder left out is the repository', async () => {
  const { asked, create } = setUp({ target: null });
  await create('p', { mode: 'new', branch: 'x' });
  assert.equal(asked[0].startPoint, 'origin/main');
});

test('without origin in reach the last fetch is used', async () => {
  const { repo, asked, create } = setUp();
  git(repo.root, 'remote', 'set-url', 'origin', repo.base + '/nowhere');
  await create('p', { repoPath: repo.root, mode: 'new', branch: 'x' });
  assert.equal(asked[0].startPoint, 'origin/main');
});

test('anything else is left as it was asked', async () => {
  const other = makeRepo();
  const cases = [
    [{}, 'off', (repo) => ({ repoPath: repo.root, mode: 'new' })],
    [{ enabled: false }, 'p', (repo) => ({ repoPath: repo.root, mode: 'new' })],
    [{}, 'p', (repo) => ({ repoPath: repo.root, mode: 'existing' })],
    [{}, 'p', (repo) => ({ repoPath: repo.root, mode: 'new', startPoint: 'v1' })],
    [{}, 'p', () => ({ repoPath: other.root, mode: 'new' })],
    [{}, 'p', (repo) => ({ repoPath: repo.base, mode: 'new' })],
    [{ target: 'gone' }, 'p', (repo) => ({ repoPath: repo.root, mode: 'new' })],
    [{}, 'p', () => undefined],
  ];
  for (const [settings, projectId, make] of cases) {
    const { repo, asked, create } = setUp(settings);
    const spec = make(repo);
    await create(projectId, spec);
    assert.equal(asked[0], spec, JSON.stringify([settings, spec]));
  }
  const { repo, asked, create } = setUp({ target: null });
  git(repo.root, 'remote', 'set-head', 'origin', '--delete');
  git(repo.root, 'update-ref', '-d', 'refs/remotes/origin/main');
  const spec = { repoPath: repo.root, mode: 'new' };
  await create('p', spec);
  assert.equal(asked[0], spec);
});

test('the managed block says how work lands only while the queue is on', () => {
  const { repo, store } = setUp();
  const section = briefSection(store, 'p');
  assert.match(section, /^## How to land work\n/);
  assert.ok(section.includes(repo.root));
  assert.match(section, /reach main only through it/);
  assert.match(section, /call land/);
  assert.ok(!/git-mq/i.test(section));
  assert.equal(briefSection(store, 'off'), '');
  saveSettings(store, 'p', { enabled: true, repository: repo.root, landing: 'direct', strategy: 'merge', target: null, written: null });
  assert.match(briefSection(store, 'p'), /reach its target branch/);
});
