// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project of two git folders, on real repositories: one whose base branch is master and has a Makefile, one on main with a
// submodule and a go.mod. Each job uses its own folder, base branch and check command, a new worktree has the submodule
// checked out, and a job that moves the submodule's commit goes to a person.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRig } = require('../testing/factory-engine-rig');
const { shellAnswer } = require('../testing/factory-shell');
const { createGitOps } = require('../src/main/factory/git-ops.ts');
const { createGateRunner } = require('../src/main/app/factory-launch.ts');
const { builtInProtectedPaths } = require('../src/common/factory/protected-paths.ts');

const roots = [];
after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true });
});

const GIT_ENV = {
  PATH: process.env.PATH,
  HOME: os.tmpdir(),
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_SYSTEM: os.devNull,
  GIT_AUTHOR_NAME: 'T',
  GIT_AUTHOR_EMAIL: 't@example.invalid',
  GIT_COMMITTER_NAME: 'T',
  GIT_COMMITTER_EMAIL: 't@example.invalid',
  GIT_TERMINAL_PROMPT: '0',
};

/** Runs git in `cwd`, a submodule that lives in a folder of this computer allowed. */
function sh(cwd, ...args) {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the tests run the git on PATH, in a temporary repository
  return cp.execFileSync('git', ['-c', 'protocol.file.allow=always', ...args], { cwd, env: GIT_ENV, encoding: 'utf8' });
}

/** The injected git of the engine: the same, never throwing for a non-zero code. */
function git(args, cwd) {
  return new Promise((resolve) => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- the tests run the git on PATH, in a temporary repository
    cp.execFile('git', ['-c', 'protocol.file.allow=always', ...args], { cwd, env: GIT_ENV, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: typeof err?.code === 'number' ? err.code : Number(Boolean(err)), stdout, stderr });
    });
  });
}

function write(dir, file, text) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
}

function commit(dir, message) {
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', message);
}

/** The two folders: `master` (base master by origin/HEAD, checked out on another branch, a Makefile) and `main` (a submodule, go.mod). */
function makeProject() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-project-')));
  roots.push(root);
  const origin = path.join(root, 'origin.git');
  const master = path.join(root, 'master-app');
  fs.mkdirSync(master);
  sh(root, 'init', '-q', '--bare', '-b', 'master', origin);
  sh(master, 'init', '-q', '-b', 'master');
  sh(master, 'remote', 'add', 'origin', origin);
  write(master, 'Makefile', 'test:\n\ttrue\n');
  commit(master, 'first');
  sh(master, 'push', '-q', '-u', 'origin', 'master');
  sh(master, 'remote', 'set-head', 'origin', 'master');
  sh(master, 'checkout', '-q', '-b', 'topic');

  const lib = path.join(root, 'lib');
  fs.mkdirSync(lib);
  sh(lib, 'init', '-q', '-b', 'main');
  write(lib, 'lib.txt', 'one\n');
  commit(lib, 'lib one');
  const main = path.join(root, 'main-app');
  fs.mkdirSync(main);
  sh(main, 'init', '-q', '-b', 'main');
  write(main, 'go.mod', 'module x\n');
  commit(main, 'first');
  sh(main, 'submodule', 'add', '-q', lib, 'vendor/lib');
  commit(main, 'add the submodule');
  write(lib, 'lib.txt', 'two\n');
  commit(lib, 'lib two');
  return { master, main, lib };
}

/** Ticks until no job runs and none changes; real git takes real time, which the rig's own settle does not wait for. */
async function settled(h) {
  let previous = '';
  for (const end = performance.now() + 60_000; performance.now() < end;) {
    await h.engine.tick();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const { jobs } = h.engine.state(h.P);
    const signature = JSON.stringify(jobs.map((job) => [job.id, job.stage, job.round]));
    if (!jobs.some((job) => job.active) && signature === previous) return;
    previous = signature;
  }
  throw new Error(`the engine did not settle: ${JSON.stringify(h.engine.state(h.P).jobs.map((job) => [job.id, job.stage, job.error]))} ${h.logs().join(' | ')}`);
}

test('each job of a project with two git folders uses the base branch, the check command and the submodules of its own folder', async () => {
  const { master, main, lib } = makeProject();
  const gitOps = createGitOps(git);
  const commands = [];
  const h = createRig({
    gitOps,
    repoOf: async () => null,
    defaultFolder: () => master,
    projectFolders: () => [master, main],
  });
  h.state.preflight = () => ({ ok: true, local: true, maxLevel: 'pr', repo: null, items: [] });
  h.deps.runGate = createGateRunner({
    store: h.store,
    repoOf: h.deps.repoOf,
    gitOps,
    launchFor: async () => ({ launch: null, env: {} }),
    io: {
      now: () => new Date(h.clock.t),
      runShell: async (spec) => {
        commands.push([spec.cwd, spec.args[1].split('; ').pop()]);
        return shellAnswer(spec);
      },
    },
  });
  h.enable({ rules: { checkBase: false }, folders: {}, level: 'pr' });
  // every builder commits a file; the one of the third job also moves the submodule to the newer commit of lib
  const build = h.deps.stages.impl.build;
  h.deps.stages.impl.build = async (job, input) => {
    if (job.item.key === 'todo:moves') sh(path.join(job.worktree, 'vendor/lib'), 'pull', '-q', 'origin', 'main');
    write(job.worktree, 'work.txt', `${job.id}\n`);
    commit(job.worktree, 'feat(x): work');
    return build(job, input);
  };
  h.item('todo:plain');
  h.item('todo:sub', { folder: main });
  h.item('todo:moves', { folder: main });
  assert.deepEqual((await h.engine.enqueue(h.P, ['todo:plain', 'todo:sub', 'todo:moves'])).jobs, ['001-item-plain', '002-item-sub', '003-item-moves']);
  const [plain, sub] = [h.get('001-item-plain'), h.get('002-item-sub')];
  assert.deepEqual([plain.folder, plain.baseBranch], [master, 'master']);
  assert.deepEqual([sub.folder, sub.baseBranch], [main, 'main']);
  await settled(h);

  // the job of the default folder: its own base and its own check command, in a worktree of its own folder
  const planJob = h.get('001-item-plain');
  assert.equal(planJob.stage, 'pr-ready');
  assert.equal(sh(planJob.worktree, 'rev-parse', '--git-common-dir').trim(), path.join(master, '.git'));
  assert.ok(!fs.existsSync(path.join(planJob.worktree, 'vendor')));
  assert.deepEqual(
    commands.filter(([cwd]) => cwd === planJob.worktree),
    [[planJob.worktree, 'make test']],
  );

  // the job of the folder with a submodule: its checks, and the submodule is there
  const subJob = h.get('002-item-sub');
  assert.equal(subJob.stage, 'pr-ready');
  assert.equal(sh(subJob.worktree, 'rev-parse', '--git-common-dir').trim(), path.join(main, '.git'));
  assert.equal(fs.readFileSync(path.join(subJob.worktree, 'vendor/lib/lib.txt'), 'utf8'), 'one\n');
  assert.deepEqual(
    commands.filter(([cwd]) => cwd === subJob.worktree),
    [[subJob.worktree, 'go test ./...']],
  );

  // the job that moves the submodule's commit goes to a person
  const moves = h.get('003-item-moves');
  assert.equal(moves.stage, 'needs-human');
  assert.equal(moves.humanReason, 'escalation');
  assert.equal(moves.question, 'This change needs a person: A submodule moves to another commit.');
  assert.equal(sh(path.join(moves.worktree, 'vendor/lib'), 'rev-parse', 'HEAD').trim(), sh(lib, 'rev-parse', 'HEAD').trim());

  // the state shows both folders as the engine used them
  h.engine.state(h.P);
  await new Promise((resolve) => setImmediate(resolve));
  const state = h.engine.state(h.P);
  assert.equal(state.defaultFolder, master);
  assert.deepEqual(state.folders, [
    { path: master, baseBranch: 'master', baseAuto: true, checkCommand: 'make test', checkAuto: true, submodules: false, builtInPaths: builtInProtectedPaths(), reviewSwitches: true, screenshots: true },
    { path: main, baseBranch: 'main', baseAuto: true, checkCommand: 'go test ./...', checkAuto: true, submodules: true, builtInPaths: builtInProtectedPaths(), reviewSwitches: true, screenshots: true },
  ]);
  h.cleanup();
});
