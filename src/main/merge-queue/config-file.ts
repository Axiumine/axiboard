// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The .mq.toml Axiboard writes for a repository: how it lands, and the one check, with four cores at most. The queue
// runs it in a worktree of its own, which keeps ignored folders, so a Node project's packages are installed there
// when its lockfile changes.

import fs from 'fs';
import path from 'path';
import type { Landing, Strategy } from './settings';

/** The branch the integration mode lands on; one pull request takes it to the default branch. */
export const INTEGRATION_BRANCH = 'merge-queue';

const CORES = 4;
/** What the usual runners read to keep to a number of cores, and what keeps colour codes out of a failure. */
const LIMITS = [
  'NO_COLOR=1',
  'FORCE_COLOR=0',
  `CARGO_BUILD_JOBS=${CORES}`,
  `RUST_TEST_THREADS=${CORES}`,
  `MAKEFLAGS=-j${CORES}`,
  `GOMAXPROCS=${CORES}`,
  `GOFLAGS=-p=${CORES}`,
  `PYTEST_XDIST_AUTO_NUM_WORKERS=${CORES}`,
  `DOTNET_PROCESSOR_COUNT=${CORES}`,
  `VITEST_MAX_WORKERS=${CORES}`,
  `VITEST_MAX_THREADS=${CORES}`,
  `VITEST_MAX_FORKS=${CORES}`,
].join(' ');

const INSTALLS = new Map([
  ['npm', { lock: 'package-lock.json', install: 'npm ci' }],
  ['pnpm', { lock: 'pnpm-lock.yaml', install: 'pnpm install --frozen-lockfile' }],
  ['yarn', { lock: 'yarn.lock', install: 'yarn install --frozen-lockfile' }],
]);

/** `-- --maxWorkers=4` for a test script that is Jest or Vitest alone: they read no variable for it. */
function workerFlag(root: string, command: string): string {
  if (!/^(npm|pnpm|yarn) test$/.test(command)) return '';
  try {
    const { scripts } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts?: { test?: unknown } };
    const script = String(scripts?.test);
    const alone = !/[&|;]/.test(script) && ['jest', 'vitest'].includes(script.split(' ', 1).join(''));
    return alone ? ` -- --maxWorkers=${CORES}` : '';
  } catch {
    return '';
  }
}

/** The same for the command processor of Windows, which the app's own engine runs the check with there. */
function windowsCommand(command: string, node: { lock: string; install: string } | undefined): string {
  const limits = LIMITS.split(' ')
    .map((limit) => `set "${limit}"`)
    .join(' && ');
  if (!node) return `${limits} && ${command}`;
  const stamp = 'node_modules\\.merge-queue-lock';
  const made = '(if not exist node_modules mkdir node_modules)';
  const install = `fc /b ${node.lock} ${stamp} >nul 2>&1 || (${node.install} && ${made} && copy /y ${node.lock} ${stamp} >nul)`;
  return `${limits} && (${install}) && (${command})`;
}

/** The shell command of the check, for sh or for Windows' command processor. */
export function gateCommand(root: string, command: string, platform: string = process.platform): string {
  const found = INSTALLS.get(command.split(' ', 1).join(''));
  const node = found && fs.existsSync(path.join(root, found.lock)) ? found : undefined;
  const flagged = `${command}${workerFlag(root, command)}`;
  if (platform === 'win32') return windowsCommand(flagged, node);
  const run = `export ${LIMITS}; `;
  if (!node) return `${run}${flagged}`;
  const stamp = 'node_modules/.merge-queue-lock';
  const install = `cmp -s ${node.lock} ${stamp} || { ${node.install} && mkdir -p node_modules && cp ${node.lock} ${stamp}; }`;
  return `${run}{ ${install}; } && { ${flagged}; }`;
}

export function renderConfig({ landing, strategy, target, gate }: { landing: Landing; strategy: Strategy; target: string; gate: string }): string {
  return [
    '# Written by Axiboard for the merge queue of this repository.',
    '[queue]',
    // By name: "auto" can end at whatever branch the main folder has checked out.
    `target_branch = ${JSON.stringify(target)}`,
    `strategy = "${strategy}"`,
    `push_policy = "${landing === 'approve' ? 'approve' : 'auto'}"`,
    'auto_drain = false',
    'coalesce_secs = 5',
    '',
    '[worktrees]',
    'pool_size = 0',
    '',
    '[[gates]]',
    'name = "check"',
    // A JSON string is a TOML basic string.
    `run = ${JSON.stringify(gate)}`,
    '',
  ].join('\n');
}
