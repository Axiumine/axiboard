// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository for the scenarios both merge queue engines have to pass (test/merge-queue-contract.test.js): a bare
// origin, a clone with a .mq.toml whose check is a node script (so it runs with sh and with cmd), and sessions'
// worktrees. A check fails on a file named BREAK and waits while `hang` exists.
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { git, commit, makeRepo, worktree } = require('./merge-queue-repo');

const check = (/** @type {string} */ hang) => `const fs = require('node:fs');
// Gives up after five minutes: a test that failed must not leave it waiting for ever.
const until = Date.now() + 300000;
// Says that it runs, for a test that stops it in the middle.
if (fs.existsSync(${JSON.stringify(hang)})) fs.writeFileSync(${JSON.stringify(`${hang}.running`)}, '');
const wait = () => {
  if (fs.existsSync(${JSON.stringify(hang)}) && Date.now() < until) return setTimeout(wait, 50);
  if (fs.existsSync('BREAK')) { console.log('not ok 1 - adds numbers'); process.exit(1); }
};
wait();
`;

const config = ({ push = 'auto', strategy = 'merge', gate = 'node check.js', extra = '' } = {}) =>
  `[queue]\ntarget_branch = "main"\nauto_drain = false\ncoalesce_secs = 0\nstrategy = "${strategy}"\npush_policy = "${push}"\n${extra}\n` + `[[gates]]\nname = "verify"\nrun = ${JSON.stringify(gate)}\n\n[worktrees]\npool_size = 0\n`;

function contractRepo(/** @type {Parameters<typeof config>[0]} */ options) {
  const repo = makeRepo({ a: 'a\n' });
  const hang = path.join(repo.base, 'hang');
  const settings = config(options);
  commit(repo.root, { 'check.js': check(hang), '.mq.toml': settings }, 'check');
  git(repo.root, 'push', '--quiet', 'origin', 'main');
  /** A session's own worktree, with a commit that writes `file`. */
  const work = (/** @type {string} */ name, file = name, content = `${name}\n`) => {
    const folder = worktree(repo, name);
    commit(folder, { [file]: content }, `feat: ${name}`);
    return folder;
  };
  const onOrigin = (/** @type {string} */ file) => git(repo.origin, 'show', `main:${file}`);
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the git of the computer the tests run on
  const landed = (/** @type {string} */ file) => cp.spawnSync('git', ['cat-file', '-e', `main:${file}`], { cwd: repo.origin }).status === 0;
  /** The check is running and waits: its worktree is made, whatever the engine does before. */
  const waiting = () => until(() => fs.existsSync(`${hang}.running`));
  return { ...repo, hang, waiting, work, onOrigin, landed, settings };
}

const by = (/** @type {string} */ session) => ({ owner: 'agent', session: `axiboard://session/${session}` });

/** Every process below `pid`, and `pid`: what a crash of the app takes with it. */
function killTree(/** @type {number} */ pid) {
  if (process.platform === 'win32') {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- a program of Windows
    cp.spawnSync('taskkill', ['/pid', String(pid), '/T', '/F']);
    return;
  }
  const rows = cp
    .execFileSync('/bin/ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' })
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number));
  const found = [pid];
  for (const parent of found) for (const [child, ppid] of rows) if (child && ppid === parent) found.push(child);
  for (const one of found) {
    try {
      process.kill(one, 'SIGKILL');
    } catch {
      /* gone */
    }
  }
}

async function until(/** @type {() => unknown} */ what, ms = 60_000) {
  for (const end = performance.now() + ms; performance.now() < end;) {
    if (await what()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`never: ${String(what)}`);
}

/** A drain in a process of its own, which `crash` kills with all it started. `module` exports `create`. */
function drainApart(/** @type {string} */ root, /** @type {string} */ engine) {
  const script = `const { createEngine } = require(${JSON.stringify(path.join(__dirname, 'merge-queue-engines'))});
    createEngine(${JSON.stringify(engine)}).drain(${JSON.stringify(root)}).then(() => process.exit(0), () => process.exit(1));`;
  const child = cp.spawn(process.execPath, ['-e', script], { stdio: 'ignore' });
  /** @type {Promise<void>} */
  const ended = new Promise((resolve) => child.once('close', () => resolve()));
  return {
    crash: async () => {
      killTree(Number(child.pid));
      await ended;
    },
  };
}

module.exports = { contractRepo, config, by, until, killTree, drainApart };
