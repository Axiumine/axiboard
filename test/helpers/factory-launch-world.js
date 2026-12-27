// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What factory-launch.test.js and factory-launch-tools.test.js share.

const paths = require('../../testing/paths');
const { shellAnswer } = require('../../testing/factory-shell');

const { appendLog, configDirOf, createClaudeFinder, createCodexEnvOf, createCodexFinder, createGateRunner, createGitLayoutOf, createLaunchFor, createSandboxOf, createSetup, createShots, readFile, realpath, writeFile } = require(paths.file('src/main/app/factory-launch'));
const { defaultFactorySettings, defaultFolderSettings } = require(paths.file('src/common/factory/settings'));

const JOB = {
  id: '001-a',
  projectId: 'p1',
  folder: '/repo',
  baseBranch: 'main',
  worktree: '/trees/001',
  branch: 'job/001-a',
  stage: 'gate',
};

/** The deps of the gate and the setup: scripted shell, git and settings. */
function runDeps(folderSettings = {}, over = {}) {
  const ran = [];
  const settings = { ...defaultFactorySettings(), folders: { '/repo': { ...defaultFolderSettings(), checkCommand: 'npm test', setupCommand: 'npm ci', protectedPaths: ['.github/**'], ...folderSettings } } };
  const answers = { code: 0, stdout: 'all good\n', stderr: '', timedOut: false, cancelled: false };
  const git = { changes: [], gitCalls: [], treeCalls: [], tree: {} };
  const deps = {
    store: { settings: () => settings, getJob: () => null },
    repoOf: async () => 'o/r',
    gitOps: {
      head: async () => 'c'.repeat(40),
      changes: async (dir, base) => {
        git.gitCalls.push(['changes', dir, base]);
        return git.changes;
      },
      packageChanges: async (dir, base) => {
        git.gitCalls.push(['packageChanges', dir, base]);
        return { dependencies: false, scripts: false };
      },
      treeNames: async (dir, base, folder) => {
        git.treeCalls.push([dir, base, folder]);
        return git.tree[folder] ?? [];
      },
    },
    launchFor: async (projectId, cwd) => ({ launch: { shell: '/bin/zsh' }, env: { CWD: cwd, PROJECT: projectId } }),
    io: {
      runShell: async (spec) => {
        ran.push(spec);
        return shellAnswer(spec, { ...answers, ...over });
      },
      now: () => new Date(1_700_000_000_000 + ran.length * 2500),
    },
  };
  return { deps, ran, git };
}

module.exports = { createLaunchFor, configDirOf, createGateRunner, createSetup, createGitLayoutOf, createShots, createClaudeFinder, appendLog, createCodexFinder, createSandboxOf, realpath, createCodexEnvOf, writeFile, readFile, defaultFactorySettings, defaultFolderSettings, JOB, runDeps };
