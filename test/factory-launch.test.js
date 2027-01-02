// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the factory runs programs out of sight (src/main/app/factory-launch.ts): the launch and the environment of a
// project's folder, the gate, the setup of a worktree, where `claude` is and the log of a stage.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { markerOf } = require('../testing/factory-shell');
const { createLaunchFor, configDirOf, runDeps, createGateRunner, JOB, defaultFactorySettings, defaultFolderSettings, createSetup } = require('./helpers/factory-launch-world');

const warned = [];

/** The deps of createLaunchFor, over scripted answers. */
function launchDeps(over = {}) {
  const accounts = new Map([
    ['default', null],
    ['/home/me/.claude-work', '/home/me/.claude-work'],
  ]);
  return {
    projects: {
      claudeAccountOf: (projectId) => ({ work: '/home/me/.claude-work', home: 'default', stale: '/gone' })[projectId] ?? null,
      envFilesFor: async (projectId, cwd) => [`${cwd}/.axiboard.env`],
      launchContext: () => ({ addDirs: ['/other'], env: { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1', AXIBOARD_MCP_TOKEN: 'secret', GONE: undefined } }),
    },
    claudeAccounts: { ids: () => [...accounts.keys()], has: (id) => accounts.has(id), configDir: (id) => accounts.get(id) ?? null },
    shell: {
      resolveShell: (id) => (id === 'auto' ? { path: '/bin/zsh', args: ['-l'] } : { path: id === 'wsl' ? 'wsl.exe' : '/bin/bash' }),
      isWslShell: (shell) => shell === 'wsl.exe',
      claudeAccountPrefix: (shell, configDir) => `[${shell} ${configDir}] `,
      effectiveShellProfileId: (folder) => (folder === '/wsl' ? 'wsl' : 'bash'),
    },
    cleanPtyEnv: { PATH: '/usr/bin', HOME: '/home/me', UNSET: undefined, AXIBOARD_MCP_TOKEN: 'leak' },
    isTokenVar: (name) => name.endsWith('_TOKEN'),
    log: { warn: (...args) => warned.push(args) },
    ...over,
  };
}

test('the launch of a folder is the shell, the env files, the project variables and the account of its sessions', async () => {
  const launched = await createLaunchFor(launchDeps())('work', '/repo');
  assert.deepEqual(launched.launch, { shell: '/bin/bash', extraArgs: [], envFiles: ['/repo/.axiboard.env'], accountPrefix: '[/bin/bash /home/me/.claude-work] ' });
  assert.deepEqual(launched.env, {
    PATH: '/usr/bin',
    HOME: '/home/me',
    CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1',
    CLAUDE_CONFIG_DIR: '/home/me/.claude-work',
  });
});

test('a project with no account of its own, or one the app lost, runs with no prefix and no CLAUDE_CONFIG_DIR', async () => {
  for (const projectId of ['plain', 'stale']) {
    const { launch, env } = await createLaunchFor(launchDeps())(projectId, '/repo');
    assert.equal(launch.accountPrefix, '', projectId);
    assert.equal('CLAUDE_CONFIG_DIR' in env, false, projectId);
  }
});

test('with a single Claude account there is no prefix, though the project names it', async () => {
  const deps = launchDeps();
  deps.claudeAccounts.ids = () => ['/home/me/.claude-work'];
  const { launch, env } = await createLaunchFor(deps)('work', '/repo');
  assert.equal(launch.accountPrefix, '');
  assert.equal(env.CLAUDE_CONFIG_DIR, '/home/me/.claude-work');
});

test('the default account has no folder to set: no CLAUDE_CONFIG_DIR, and the prefix unsets it', async () => {
  const deps = launchDeps();
  deps.projects.claudeAccountOf = () => 'default';
  const { launch, env } = await createLaunchFor(deps)('p', '/repo');
  assert.equal(launch.accountPrefix, '[/bin/bash null] ');
  assert.equal('CLAUDE_CONFIG_DIR' in env, false);
});

test('a project with no extra folders gets no project variables', async () => {
  const deps = launchDeps();
  deps.projects.launchContext = () => ({ addDirs: [], env: {} });
  assert.deepEqual((await createLaunchFor(deps)('plain', '/repo')).env, { PATH: '/usr/bin', HOME: '/home/me' });
  deps.projects.launchContext = () => null;
  assert.deepEqual((await createLaunchFor(deps)('plain', '/repo')).env, { PATH: '/usr/bin', HOME: '/home/me' });
});

test("a shell inside WSL cannot run out of sight: the computer's own takes its place, with its arguments", async () => {
  const { launch } = await createLaunchFor(launchDeps())('plain', '/wsl');
  assert.equal(launch.shell, '/bin/zsh');
  assert.deepEqual(launch.extraArgs, ['-l']);
});

test('the env files that cannot be read are left out and logged, the run goes on', async () => {
  warned.length = 0;
  const deps = launchDeps();
  deps.projects.envFilesFor = async () => {
    throw new Error('disk gone');
  };
  const { launch, env } = await createLaunchFor(deps)('work', '/repo');
  assert.deepEqual(launch.envFiles, []);
  assert.equal(env.CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD, undefined);
  assert.deepEqual(warned, [['[factory] environment files', 'disk gone']]);
});

test("configDirOf is the folder of the project's account, null for ~/.claude, and nothing for a project that chose none", () => {
  const deps = launchDeps();
  assert.equal(configDirOf(deps, 'work'), '/home/me/.claude-work');
  assert.equal(configDirOf(deps, 'home'), null);
  assert.equal(configDirOf(deps, 'plain'), undefined, "the app's own, which a CLAUDE_CONFIG_DIR may name");
  assert.equal(configDirOf(deps, 'stale'), undefined);
});

test("the gate runs the folder's check command in the worktree, with the folder's launch, and measures from the base on the remote", async () => {
  const { deps, ran, git } = runDeps();
  const { report, log } = await createGateRunner(deps)(JOB);
  assert.equal(ran.length, 1);
  assert.deepEqual(ran[0], {
    cli: 'claude',
    binary: 'sh',
    args: ['-c', `echo ${markerOf(ran[0])}; echo ${markerOf(ran[0])} >&2; npm test`],
    cwd: '/trees/001',
    env: { CWD: '/trees/001', PROJECT: 'p1' },
    timeoutMs: 30 * 60 * 1000,
    launch: { shell: '/bin/zsh' },
  });
  assert.equal(report.pass, true);
  assert.equal(report.commit, 'c'.repeat(40));
  assert.equal(log, 'all good\n');
  assert.deepEqual(git.gitCalls, [
    ['changes', '/trees/001', 'origin/main'],
    ['packageChanges', '/trees/001', 'origin/main'],
  ]);
});

test('the gate of a folder with no GitHub remote measures from the local base, and a stacked job from its parent', async () => {
  const { deps, git } = runDeps();
  deps.repoOf = async () => null;
  await createGateRunner(deps)(JOB);
  assert.equal(git.gitCalls[0][2], 'main');
  deps.store.getJob = () => ({ stage: 'pr-ready', branch: 'job/000-parent' });
  await createGateRunner(deps)({ ...JOB, parentJobId: '000-parent' });
  assert.equal(git.gitCalls[2][2], 'job/000-parent');
});

test('the gate fails on a protected path, and on a folder with no settings it has the defaults (no command: it fails)', async () => {
  const { deps, git } = runDeps();
  git.changes = [{ status: 'M', path: '.github/workflows/ci.yml' }];
  const { report } = await createGateRunner(deps)(JOB);
  assert.equal(report.pass, false);
  assert.deepEqual(report.protected, ['.github/workflows/ci.yml']);
  const none = await createGateRunner(deps)({ ...JOB, folder: '/elsewhere' });
  assert.equal(none.report.pass, false);
  assert.match(none.log, /No check command is set/);
});

test('the gate of a folder with no check command of its own runs the one its repository has, and the one that is set wins', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gate-repo-'));
  try {
    fs.writeFileSync(path.join(repo, 'Cargo.toml'), '');
    const found = runDeps({ checkCommand: '' });
    const { report } = await createGateRunner(found.deps)({ ...JOB, folder: '/repo' });
    assert.equal(found.ran.length, 0, 'nothing is found in /repo: the gate has no command to run');
    assert.equal(report.pass, false);

    const settings = { ...defaultFactorySettings(), folders: { [repo]: { ...defaultFolderSettings(), checkCommand: '' } } };
    const own = runDeps();
    own.deps.store.settings = () => settings;
    const auto = await createGateRunner(own.deps)({ ...JOB, folder: repo });
    assert.equal(own.ran[0].args[1].endsWith('; cargo test'), true);
    assert.equal(auto.report.pass, true);

    settings.folders[repo].checkCommand = ' make ci ';
    await createGateRunner(own.deps)({ ...JOB, folder: repo });
    assert.equal(own.ran[1].args[1].endsWith('; make ci'), true);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('the gate also protects the built-in paths a folder saved before does not list', async () => {
  const { deps, git } = runDeps({ protectedPaths: ['.github/**'] });
  git.changes = [
    { status: 'M', path: 'tsconfig.base.json' },
    { status: 'M', path: 'src/a.ts' },
  ];
  const { report } = await createGateRunner(deps)(JOB);
  assert.equal(report.pass, false);
  assert.deepEqual(report.protected, ['tsconfig.base.json']);
});

test("a repository that has Axiboard's own gate files loses no protection, and one that has not is not bothered by their names", async () => {
  const own = runDeps();
  own.git.tree = { '': ['local.sh', '.code-caps-baseline.json'], scripts: ['scripts/hooks.ts', 'scripts/third-party-extra.js'], 'shared/src': ['shared/src/remote-protocol.ts'] };
  own.git.changes = [
    { status: 'M', path: 'scripts/hooks.ts' },
    { status: 'D', path: '.code-caps-baseline.json' },
    { status: 'M', path: 'shared/src/remote-protocol.ts' },
    { status: 'M', path: 'scripts/third-party-extra.js' },
    { status: 'M', path: 'local.sh' },
    { status: 'M', path: 'src/a.ts' },
  ];
  const checked = await createGateRunner(own.deps)(JOB);
  assert.equal(checked.report.pass, false);
  assert.deepEqual(checked.report.protected.sort(), ['.code-caps-baseline.json', 'local.sh', 'scripts/hooks.ts', 'scripts/third-party-extra.js', 'shared/src/remote-protocol.ts']);
  assert.deepEqual(
    own.git.treeCalls.map(([dir, base]) => [dir, base]),
    [
      ['/trees/001', 'origin/main'],
      ['/trees/001', 'origin/main'],
      ['/trees/001', 'origin/main'],
    ],
    'the base is read, in the worktree, and never the branch',
  );
  const other = runDeps();
  other.git.changes = [
    { status: 'M', path: 'scripts/hooks.ts' },
    { status: 'M', path: 'shared/src/remote-protocol.ts' },
  ];
  const free = await createGateRunner(other.deps)(JOB);
  assert.deepEqual([free.report.pass, free.report.protected], [true, []]);
  const preload = runDeps();
  preload.git.changes = [{ status: 'A', path: 'local.sh' }];
  const added = await createGateRunner(preload.deps)(JOB);
  assert.deepEqual([added.report.pass, added.report.protected], [false, ['local.sh']], 'local.sh is protected even where the base does not have it');
});

test("the gate and the setup hand the function that stops them to the shell run, and the gate's purpose does not change what runs", async () => {
  const stops = [];
  const onKill = (kill) => stops.push(kill);
  const { deps, ran } = runDeps();
  await createGateRunner(deps)(JOB, 'merge', { onKill });
  await createSetup(deps)(JOB, { onKill });
  assert.equal(ran.length, 2);
  assert.equal(ran[0].onKill, onKill);
  assert.equal(ran[1].onKill, onKill);
  await createGateRunner(deps)(JOB, 'round');
  await createSetup(deps)(JOB);
  assert.equal('onKill' in ran[2], false);
  assert.equal('onKill' in ran[3], false);
});

test('the gate of a job with no worktree is an error', async () => {
  const { deps } = runDeps();
  await assert.rejects(createGateRunner(deps)({ ...JOB, worktree: undefined }), /no worktree yet/);
});

test("the setup runs the folder's command in the new worktree; no command is a success without a run", async () => {
  const { deps, ran } = runDeps();
  assert.deepEqual(await createSetup(deps)(JOB), { ok: true });
  assert.deepEqual(
    ran.map((spec) => [spec.args[1].replace(/axiboard-output-[0-9a-f-]+/g, 'M'), spec.cwd, spec.timeoutMs]),
    [['echo M; echo M >&2; npm ci', '/trees/001', 30 * 60 * 1000]],
  );
  const none = runDeps({ setupCommand: '  ' });
  assert.deepEqual(await createSetup(none.deps)(JOB), { ok: true });
  assert.deepEqual(none.ran, []);
  assert.deepEqual(await createSetup(none.deps)({ ...JOB, folder: '/elsewhere' }), { ok: true });
});

test('a setup that fails says how and what it printed; one that runs too long says so', async () => {
  const failed = runDeps({}, { code: 2, stdout: 'x'.repeat(2000) + 'npm ERR! no network\n', stderr: 'boom\n' });
  const error = await createSetup(failed.deps)(JOB);
  assert.match(error.error, /^The setup command failed \(exit code 2\): x+npm ERR! no network\nboom$/);
  assert.ok(error.error.length < 700);
  const slow = runDeps({}, { code: -1, timedOut: true });
  assert.deepEqual(await createSetup(slow.deps)(JOB), { error: 'The setup command did not end in time: all good' });
});
