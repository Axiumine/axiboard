// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reviews, rules and tries of the agents (src/main/agents/quality/) for tests: real repositories in temporary
// folders, the tables on a database in memory, and agents that are made up.
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../../testing/paths');
const { memoryDatabase } = require('../../testing/memory-sqlite');
const { git, makeRepo, commit, ownGitConfig } = require('../../testing/merge-queue-repo');

const { createAgentTables } = require(paths.file('src/main/agents/schema.ts'));
const { QualityStore } = require(paths.file('src/main/agents/quality/store.ts'));
const { runGit } = require(paths.file('src/main/factory/git-run.ts'));

const agent = (/** @type {string} */ id, more = {}) => ({ id, name: `Agent ${id}`, role: 'Reviews changes.', instructions: '', cli: 'claude', model: 'opus', effort: 'high', status: 'active', approved: true, ...more });

/** The agents by id, and a store of the quality tables. */
function qualityWorld(profiles = [agent('a'), agent('b', { cli: 'codex' })]) {
  const database = memoryDatabase();
  createAgentTables(database);
  const byId = new Map(profiles.map((one) => [one.id, one]));
  let ids = 0;
  return { database, store: new QualityStore(database), byId, profile: (/** @type {string} */ id) => byId.get(id) ?? null, newId: () => `id-${String(++ids).padStart(4, '0')}`, now: () => '2026-03-01T10:00:00.000Z' };
}

const head = (/** @type {string} */ folder) => git(folder, 'rev-parse', 'HEAD').trim();

/** Files written and left uncommitted. */
function write(/** @type {string} */ folder, /** @type {Record<string, string>} */ files) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), content);
  }
}

/** A repository on a branch of its own, started from a pushed main. */
function branchRepo(/** @type {Record<string, string>} */ files = { 'a.txt': 'one\n' }, branch = 'work') {
  const repo = makeRepo(files);
  git(repo.root, 'switch', '--quiet', '-c', branch);
  return repo;
}

module.exports = { agent, qualityWorld, runGit, git, makeRepo, branchRepo, commit, ownGitConfig, head, write };
