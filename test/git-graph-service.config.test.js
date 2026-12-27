// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-service.ts, the stored config of a repository: a git that cannot tell the root commits does not overwrite what is
// stored, and a repository with no commit is told from a git that failed.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const service = require(srcPaths.file('git-graph-service'));
const realGit = require(srcPaths.file('git'));

function makeDb() {
  const rows = new Map();
  const writes = [];
  return {
    writes,
    getSetting: (key) => (rows.has(key) ? JSON.parse(JSON.stringify(rows.get(key))) : null),
    setSetting: (key, value) => {
      writes.push(key);
      rows.set(key, JSON.parse(JSON.stringify(value)));
    },
  };
}

function setup(extra = {}) {
  const infos = [];
  const db = makeDb();
  service.init({ db, log: { info: (...a) => infos.push(a), error() {} }, git: realGit, ...extra });
  return { db, infos };
}

function configGit(roots) {
  const rootCommitHashes = async () => {
    if (roots instanceof Error) throw roots;
    return roots;
  };
  return { ...realGit, rootCommitHashes };
}

test('a git that cannot tell the root commits does not overwrite the config that is stored', async () => {
  const { db } = setup({ git: configGit(['aaa']) });
  await service.setGitGraphRepoConfig('/r', { showTags: false, columnWidths: { subject: 321 } });
  const stored = db.getSetting('gitGraph.repo:/r');
  assert.deepEqual(stored.rootCommitHashes, ['aaa']);
  const writes = db.writes.length;
  const { infos } = setup({ db, git: configGit(new Error('git did not answer within 60 s')) });
  const read = await service.getGitGraphRepoConfig('/r');
  assert.equal(read.config.showTags, false, 'the settings of the graph are those that were stored');
  assert.deepEqual(read.config.columnWidths, { subject: 321 });
  assert.deepEqual(read.config.rootCommitHashes, ['aaa'], 'and so is the identity of the repository');
  assert.deepEqual(db.getSetting('gitGraph.repo:/r'), stored);
  assert.equal(db.writes.length, writes, 'nothing was written');
  const changed = await service.setGitGraphRepoConfig('/r', { showStashes: false });
  assert.deepEqual([changed.config.showTags, changed.config.showStashes], [false, false], 'a setting changed meanwhile builds on the stored ones');
  assert.deepEqual(db.getSetting('gitGraph.repo:/r').rootCommitHashes, ['aaa']);
  assert.ok(
    infos.some((info) => info[0] === '[git-graph] root commits unreadable'),
    'the failure is in the log',
  );
});

test('a git that cannot tell the root commits gives the defaults of a repository nobody stored, and stores nothing', async () => {
  const { db } = setup({ git: configGit(new Error('git did not answer')) });
  const read = await service.getGitGraphRepoConfig('/new');
  assert.equal(read.config.showTags, true);
  assert.equal(db.writes.length, 0);
});

test('a repository with no commit at all keeps its config, and another repository at the same path does not inherit it', async () => {
  const { db } = setup({ git: configGit([]) });
  await service.setGitGraphRepoConfig('/empty', { showTags: false });
  assert.equal((await service.getGitGraphRepoConfig('/empty')).config.showTags, false);
  setup({ db, git: configGit(['bbb']) });
  assert.equal((await service.getGitGraphRepoConfig('/empty')).config.showTags, true, 'it has a root now: the config of an empty repository is not its');
});
