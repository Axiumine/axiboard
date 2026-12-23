// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the app's own merge queue engine share: its state file, and a git that can be made to fail.
const fs = require('node:fs');
const path = require('node:path');

const { runGit } = require('../src/main/factory/git-run');
const { createNativeEngine } = require('../src/main/merge-queue/native/native-engine');

/** @typedef {import('../src/main/merge-queue/native/store').State} State */
/** @typedef {import('../src/main/factory/git-run').GitOutput} GitOutput */

const folderOf = (/** @type {string} */ root) => path.join(root, '.git', 'axiboard-queue');
/** @returns {State} */
const stateOf = (/** @type {string} */ root) => JSON.parse(fs.readFileSync(path.join(folderOf(root), 'state.json'), 'utf8'));

/** Changes the state file, as time or a drain that died would. */
function edit(/** @type {string} */ root, /** @type {(state: State) => void} */ change) {
  const state = stateOf(root);
  change(state);
  fs.writeFileSync(path.join(folderOf(root), 'state.json'), JSON.stringify(state));
}

/** An engine whose git answers what `instead` returns for a command, when it returns something. */
function engineWith(/** @type {(args: string[], folder: string) => GitOutput | undefined | Promise<GitOutput | undefined>} */ instead) {
  const git = async (/** @type {string[]} */ args, /** @type {string} */ folder) => (await instead(args, folder)) ?? (await runGit(args, folder));
  return createNativeEngine({ git });
}

const failure = (code = 1, stderr = 'no') => ({ code, stdout: '', stderr });

module.exports = { folderOf, stateOf, edit, engineWith, failure };
