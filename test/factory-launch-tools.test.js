// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of factory-launch.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createGitLayoutOf, runDeps, JOB, createShots, createSetup, createClaudeFinder, appendLog, createCodexFinder, createSandboxOf, realpath, createCodexEnvOf, writeFile, readFile } = require('./helpers/factory-launch-world');

test("the setup's error and the gate's log keep the shell's banner out; a shell that never ran the setup is an error", async () => {
  const failed = runDeps({}, { code: 2, stdout: 'npm ERR! no network\n' });
  const error = await createSetup(failed.deps)(JOB);
  assert.equal(error.error, 'The setup command failed (exit code 2): npm ERR! no network');
  const silent = runDeps();
  silent.deps.io.runShell = async () => ({ code: 0, stdout: 'Welcome to host-9\n10.1.2.3\n', stderr: '', timedOut: false, cancelled: false });
  assert.deepEqual(await createSetup(silent.deps)(JOB), { error: 'The setup command failed (exit code 0): the shell did not run the command' });
});

test('a setup in a job with no worktree is an error', async () => {
  const { deps } = runDeps();
  await assert.rejects(createSetup(deps)({ ...JOB, worktree: undefined }), /no worktree yet/);
});

test("claude is looked for on the PATH of the app, then in the folders of a user's own install, under every name it has", () => {
  const seen = [];
  const find = (existing) =>
    createClaudeFinder({
      env: { PATH: '/usr/bin:/bin' },
      home: '/home/me',
      findBinary: (name, { pathEnv }) => {
        seen.push([name, pathEnv]);
        return existing(name);
      },
    });
  assert.equal(find((name) => (name === 'claude' ? '/usr/bin/claude' : null))(), '/usr/bin/claude');
  assert.equal(seen[0][0], 'claude');
  assert.equal(seen[0][1], ['/usr/bin:/bin', ...['.local/bin', '.claude/local', '.npm-global/bin', '.bun/bin', '.volta/bin'].map((dir) => path.join('/home/me', dir))].join(path.delimiter));
  assert.equal(find((name) => (name === 'claude.cmd' ? 'C:\\claude.cmd' : null))(), 'C:\\claude.cmd');
  assert.equal(find(() => null)(), null);
});

test("with no PATH at all, claude is still looked for in the user's own folders", () => {
  let looked = '';
  const finder = createClaudeFinder({
    env: {},
    home: '/home/me',
    findBinary: (name, { pathEnv }) => {
      looked = pathEnv;
      return null;
    },
  });
  assert.equal(finder(), null);
  assert.ok(looked.startsWith(path.join('/home/me', '.local/bin')));
});

test('appendLog makes the folder and adds to the file; a log that cannot be written does not throw', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-factory-log-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'deep', 'er', 'build.log');
  appendLog(file, 'one\n');
  appendLog(file, 'two\n');
  assert.equal(fs.readFileSync(file, 'utf8'), 'one\ntwo\n');
  fs.writeFileSync(path.join(dir, 'a-file'), '');
  assert.doesNotThrow(() => appendLog(path.join(dir, 'a-file', 'x.log'), 'lost'));
});

test("codex is looked for on the PATH of the app, then in the folders of a user's own install, Homebrew and every nvm node", () => {
  const seen = [];
  const find = (existing, readDir = () => ['v22.1.0', 'v24.24.0']) =>
    createCodexFinder(
      {
        env: { PATH: '/usr/bin' },
        home: '/home/me',
        findBinary: (name, { pathEnv }) => {
          seen.push([name, pathEnv]);
          return existing(name);
        },
      },
      readDir,
    );
  assert.equal(find((name) => (name === 'codex' ? '/usr/bin/codex' : null))(), '/usr/bin/codex');
  const dirs = seen[0][1].split(path.delimiter);
  assert.deepEqual(dirs.slice(0, 2), ['/usr/bin', path.join('/home/me', '.local/bin')]);
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin', path.join('/home/me', '.nvm/versions/node/v22.1.0/bin'), path.join('/home/me', '.nvm/versions/node/v24.24.0/bin')]) assert.ok(dirs.includes(dir), dir);
  assert.equal(find((name) => (name === 'codex.exe' ? 'C:\\codex.exe' : null))(), 'C:\\codex.exe');
  assert.equal(find(() => null)(), null);
  const noNvm = [];
  createCodexFinder(
    {
      env: {},
      home: '/home/me',
      findBinary: (name, { pathEnv }) => {
        noNvm.push(pathEnv);
        return null;
      },
    },
    () => {
      throw new Error('no nvm');
    },
  )();
  assert.ok(!noNvm[0].includes('.nvm') && noNvm[0].includes('/opt/homebrew/bin'));
});

test('the nvm folders are read from the disk by default, and none there is no problem', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-codex-find-'));
  const looked = [];
  const finder = () =>
    createCodexFinder({
      env: {},
      home,
      findBinary: (name, { pathEnv }) => {
        looked.push(pathEnv);
        return null;
      },
    })();
  finder();
  assert.ok(!looked[0].includes('.nvm'));
  fs.mkdirSync(path.join(home, '.nvm', 'versions', 'node', 'v20.0.0'), { recursive: true });
  finder();
  assert.ok(looked.at(-1).includes(path.join(home, '.nvm', 'versions', 'node', 'v20.0.0', 'bin')));
  fs.rmSync(home, { recursive: true, force: true });
});

/** A git that answers `rev-parse` and `config` as scripted. */
/** The screenshot command of a folder over a scripted run, which writes `pictures` (name to bytes) where it is told. */
function shotsRig(pictures, { command = 'npm run shots', answer = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-shots-'));
  const { deps, ran } = runDeps({ screenshotCommand: command }, answer);
  const runShell = deps.io.runShell;
  deps.io.runShell = async (spec) => {
    for (const [name, bytes] of Object.entries(pictures)) fs.writeFileSync(path.join(spec.env.AXIBOARD_SHOTS_DIR, name), Buffer.alloc(bytes));
    if (pictures['a.png']) fs.symlinkSync('/etc/hosts', path.join(spec.env.AXIBOARD_SHOTS_DIR, 'link.png'));
    return runShell(spec);
  };
  const dir = path.join(root, 'p1', JOB.id, 'round-2', 'shots');
  return { take: createShots({ ...deps, dirOf: (projectId, jobId) => path.join(root, projectId, jobId) }), ran, dir, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('the screenshot command runs in the worktree, and only plain pictures of a fair size are kept', async () => {
  const many = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`z${String(i).padStart(2, '0')}.webp`, 1]));
  const rig = shotsRig({ 'b.jpg': 5, 'a.png': 5, 'notes.txt': 5, 'big.png': 9 * 1024 * 1024, 'a b.png': 5, ...many });
  try {
    fs.mkdirSync(rig.dir, { recursive: true });
    fs.writeFileSync(path.join(rig.dir, 'aa-old.png'), 'x');
    const stops = [];
    const { files, error } = await rig.take({ ...JOB, round: 2 }, { onKill: (kill) => stops.push(kill) });
    assert.equal(error, undefined);
    assert.deepEqual(
      files.slice(0, 3),
      ['a.png', 'b.jpg', 'z00.webp'].map((name) => path.join(rig.dir, name)),
      'a link, a big one, another kind and those of an earlier try are left out',
    );
    assert.equal(files.length, 12);
    assert.equal(rig.ran[0].cwd, '/trees/001');
    assert.equal(rig.ran[0].env.CWD, '/trees/001');
    assert.equal(rig.ran[0].timeoutMs, 10 * 60 * 1000);
    assert.equal(typeof rig.ran[0].onKill, 'function');
  } finally {
    rig.cleanup();
  }
});

test('a folder with no screenshot command takes none; one that fails or never ends says why', async () => {
  const none = shotsRig({}, { command: '  ' });
  const failed = shotsRig({ 'b.png': 1 }, { answer: { code: 3, stderr: 'no display\n' } });
  const slow = shotsRig({}, { answer: { code: -1, timedOut: true } });
  try {
    assert.equal(await none.take({ ...JOB, round: 2 }), null);
    assert.deepEqual(none.ran, []);
    assert.equal(await none.take({ ...JOB, folder: '/elsewhere', round: 2 }), null);
    const { files, error } = await failed.take({ ...JOB, round: 2 });
    assert.deepEqual(files, []);
    assert.match(error, /^the screenshot command failed with exit code 3: all good\nno display$/);
    assert.match((await slow.take({ ...JOB, round: 2 })).error, /^the screenshot command did not end in time/);
  } finally {
    for (const rig of [none, failed, slow]) rig.cleanup();
  }
});

test('the sandbox of a builder opens the git data of its worktree, but not the hooks, the configuration and the credentials', async () => {
  const io = { git: layoutGit().git, home: '/home/me', env: { SSH_AUTH_SOCK: '/run/agent' } };
  const { sandbox } = JSON.parse(await createSandboxOf(io, 'darwin')('/trees/001'));
  assert.deepEqual([sandbox.enabled, sandbox.failIfUnavailable, sandbox.allowUnsandboxedCommands], [true, true, false]);
  const { allowWrite, denyWrite, denyRead, allowRead } = sandbox.filesystem;
  assert.deepEqual(allowWrite.slice(0, 3), ['/repo/.git', realpath(os.tmpdir()), path.join('/home/me', '.npm')]);
  assert.deepEqual(denyWrite, [path.join('/repo/.git', 'hooks'), path.join('/repo/.git', 'config')]);
  assert.ok(denyRead.includes(path.join('/home/me', '.config/gh')));
  assert.deepEqual(allowRead, ['/home/me/.ssh/signing', '/home/me/.ssh/signing.pub']);
  assert.deepEqual(sandbox.network, { allowedDomains: ['*'], allowLocalBinding: true, allowUnixSockets: ['/run/agent'] });
});

test('a sandbox with no git worktree, no signing key and no agent opens nothing for them; on Windows there is none', async () => {
  const bare = JSON.parse(await createSandboxOf({ git: layoutGit({ revParse: { code: 128, stdout: '', stderr: '' } }).git, home: '/home/me', env: {} }, 'linux')('/t'));
  assert.deepEqual(bare.sandbox.filesystem.denyWrite, []);
  assert.deepEqual(bare.sandbox.filesystem.allowRead, []);
  assert.ok(!('allowUnixSockets' in bare.sandbox.network));
  const keyless = JSON.parse(await createSandboxOf({ git: layoutGit({ key: { code: 1, stdout: '', stderr: '' } }).git, home: '/home/me', env: {} }, 'linux')('/t'));
  assert.deepEqual(keyless.sandbox.filesystem.allowRead, []);
  await assert.rejects(createSandboxOf({ git: layoutGit().git, home: '/home/me', env: {} }, 'win32')('/t'), /no sandbox on Windows/);
});

function layoutGit({ revParse = { code: 0, stdout: '/repo/.git\n/repo/.git/worktrees/001\n', stderr: '' }, key = { code: 0, stdout: '/home/me/.ssh/signing\n', stderr: '' } } = {}) {
  const calls = [];
  const git = async (args, cwd) => {
    calls.push([args, cwd]);
    return args[0] === 'rev-parse' ? revParse : key;
  };
  return { calls, git, layout: createGitLayoutOf({ git, home: '/home/me' }) };
}

test("the git folders of a worktree: the repository's, the worktree's own, and the file of the signing key", async () => {
  const { calls, layout } = layoutGit();
  assert.deepEqual(await layout('/trees/001'), { commonDir: '/repo/.git', gitDir: '/repo/.git/worktrees/001', signingKey: '/home/me/.ssh/signing' });
  assert.deepEqual(calls, [
    [['rev-parse', '--path-format=absolute', '--git-common-dir', '--git-dir'], '/trees/001'],
    [['config', '--get', 'user.signingkey'], '/trees/001'],
  ]);
});

test('a signing key kept in the configuration, by an agent, or not set is no file to read; ~ is the home folder', async () => {
  const key = (stdout, code = 0) =>
    layoutGit({ key: { code, stdout, stderr: '' } })
      .layout('/t')
      .then((found) => found.signingKey);
  assert.equal(await key('~/.ssh/id_signing\n'), path.join('/home/me', '.ssh/id_signing'));
  assert.equal(await key('ssh-ed25519 AAAA key'), '');
  assert.equal(await key('key::ssh-ed25519 AAAA'), '');
  assert.equal(await key('', 1), '');
});

test('a folder that is not a git worktree has no layout', async () => {
  for (const revParse of [
    { code: 128, stdout: '', stderr: 'fatal' },
    { code: 0, stdout: '', stderr: '' },
    { code: 0, stdout: '/only/one\n', stderr: '' },
  ]) {
    assert.equal(await layoutGit({ revParse }).layout('/t'), null);
  }
});

test("what a Codex run's commands get: the variables of the project, not the ones every terminal has, and no token or Claude variable", () => {
  const codexEnv = createCodexEnvOf({ cleanPtyEnv: { PATH: '/usr/bin', HOME: '/home/me', LANG: 'C' }, isTokenVar: (name) => name.endsWith('_TOKEN') });
  assert.deepEqual(
    codexEnv({
      PATH: '/usr/bin',
      HOME: '/home/me',
      LANG: 'en',
      DATABASE_URL: 'postgres://x',
      GH_TOKEN: 'secret',
      CLAUDE_CONFIG_DIR: '/c',
      GONE: undefined,
      EXTRA: 'a',
    }),
    { LANG: 'en', DATABASE_URL: 'postgres://x', EXTRA: 'a' },
  );
  assert.deepEqual(codexEnv({}), {});
});

test('writeFile makes the folder, readFile gives the text or null, realpath follows a link or gives the path back', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-factory-files-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'a', 'b', 'schema.json');
  writeFile(file, '{}');
  assert.equal(readFile(file), '{}');
  assert.equal(readFile(path.join(dir, 'missing')), null);
  fs.symlinkSync(file, path.join(dir, 'link'));
  assert.equal(realpath(path.join(dir, 'link')), fs.realpathSync(file));
  assert.equal(realpath(path.join(dir, 'missing')), path.join(dir, 'missing'));
});
