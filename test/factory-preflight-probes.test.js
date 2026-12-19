// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/factory/preflight-probes.ts: whether a commit can be signed without a prompt, and which repository is the app's own.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { codexStatus, createSigningProbe, execProgram, ownRepoOf, repoFromPackage } = require(srcPaths.file('src/main/factory/preflight-probes'));

const FOLDER = '/work/app';
const OK = { code: 0, stdout: '', stderr: '' };
const FAIL = { code: 1, stdout: '', stderr: 'no' };

/** A git that answers `config --get <key>` from a map (a missing key is code 1); the calls are recorded. */
function setup({ config = {}, programs = {} } = {}) {
  const calls = { git: [], exec: [] };
  const git = async (args, cwd) => {
    calls.git.push([args, cwd]);
    const key = args.at(-1);
    return key in config ? { code: 0, stdout: `${config[key]}\n`, stderr: '' } : FAIL;
  };
  const exec = async (file, args, opts) => {
    calls.exec.push([file, args, opts]);
    const answer = programs[file];
    return typeof answer === 'function' ? answer(args) : (answer ?? FAIL);
  };
  const canSign = createSigningProbe({ git, exec, home: '/home/me' });
  return { canSign, calls };
}

test('signing off or not set needs no key and no program', async () => {
  for (const config of [{}, { 'commit.gpgsign': 'false' }]) {
    const { canSign, calls } = setup({ config });
    assert.equal(await canSign(FOLDER), true);
    assert.deepEqual(calls.exec, []);
    assert.deepEqual(calls.git, [[['config', '--type=bool', '--get', 'commit.gpgsign'], FOLDER]]);
  }
});

test('an ssh key without a passphrase signs', async () => {
  const { canSign, calls } = setup({
    config: { 'commit.gpgsign': 'true', 'gpg.format': 'ssh', 'user.signingkey': '~/.ssh/id_ed25519' },
    programs: { 'ssh-keygen': OK },
  });
  assert.equal(await canSign(FOLDER), true);
  assert.deepEqual(calls.exec, [['ssh-keygen', ['-y', '-P', '', '-f', '/home/me/.ssh/id_ed25519'], undefined]]);
});

test('an ssh key with a passphrase signs only when the agent holds it', async () => {
  const config = { 'commit.gpgsign': 'true', 'gpg.format': 'ssh', 'user.signingkey': '/keys/id.pub' };
  const keygen = (args) => (args[0] === '-y' ? FAIL : { code: 0, stdout: '256 SHA256:abc123 me@host (ED25519)\n', stderr: '' });
  const held = setup({ config, programs: { 'ssh-keygen': keygen, 'ssh-add': { code: 0, stdout: '256 SHA256:abc123 me@host (ED25519)\n', stderr: '' } } });
  assert.equal(await held.canSign(FOLDER), true);
  assert.deepEqual(held.calls.exec.map(([file, args]) => [file, args[0]]), [['ssh-keygen', '-y'], ['ssh-keygen', '-l'], ['ssh-add', '-l']]);
  const other = setup({ config, programs: { 'ssh-keygen': keygen, 'ssh-add': { code: 0, stdout: '256 SHA256:other me (ED25519)\n', stderr: '' } } });
  assert.equal(await other.canSign(FOLDER), false);
  const noAgent = setup({ config, programs: { 'ssh-keygen': keygen, 'ssh-add': { code: 2, stdout: '', stderr: 'Could not open a connection to your authentication agent.' } } });
  assert.equal(await noAgent.canSign(FOLDER), false);
});

test('an ssh key the probe cannot read, or no key named, is not blocked on a guess', async () => {
  const config = { 'commit.gpgsign': 'true', 'gpg.format': 'ssh', 'user.signingkey': 'key::ssh-ed25519 AAAA' };
  assert.equal(await setup({ config }).canSign(FOLDER), true);
  const none = { 'commit.gpgsign': 'true', 'gpg.format': 'ssh' };
  const named = setup({ config: none });
  assert.equal(await named.canSign(FOLDER), true);
  assert.deepEqual(named.calls.exec, []);
});

test('gpg signs when a dry-run signature with the pinentry off works, with the key and the program git names', async () => {
  const config = { 'commit.gpgsign': 'true', 'user.signingkey': 'ABCD1234', 'gpg.program': '/opt/bin/gpg2' };
  const { canSign, calls } = setup({ config, programs: { '/opt/bin/gpg2': OK } });
  assert.equal(await canSign(FOLDER), true);
  assert.deepEqual(calls.exec, [['/opt/bin/gpg2', ['--batch', '--no-tty', '--pinentry-mode', 'error', '--dry-run', '-u', 'ABCD1234', '--sign'], { input: 'probe' }]]);
  const locked = setup({ config: { 'commit.gpgsign': 'true', 'gpg.format': 'openpgp' }, programs: { gpg: FAIL } });
  assert.equal(await locked.canSign(FOLDER), false);
  assert.deepEqual(locked.calls.exec[0], ['gpg', ['--batch', '--no-tty', '--pinentry-mode', 'error', '--dry-run', '--sign'], { input: 'probe' }]);
});

test('another signing format is not tried', async () => {
  const { canSign, calls } = setup({ config: { 'commit.gpgsign': 'true', 'gpg.format': 'x509' } });
  assert.equal(await canSign(FOLDER), true);
  assert.deepEqual(calls.exec, []);
});

test('execProgram resolves with the exit code, the output and the input it was given, and never rejects', async () => {
  const echo = await execProgram(process.execPath, ['-e', 'process.stdin.on("data", (d) => process.stdout.write(d))'], { input: 'hello' });
  assert.deepEqual([echo.code, echo.stdout], [0, 'hello']);
  const quiet = await execProgram(process.execPath, ['-e', 'process.stdin.resume(); process.stdin.on("end", () => process.exit(0))']);
  assert.equal(quiet.code, 0);
  const failed = await execProgram(process.execPath, ['-e', 'process.stderr.write("bad"); process.exit(3)']);
  assert.deepEqual([failed.code, failed.stdout], [3, '']);
  assert.match(failed.stderr, /bad/);
  const silent = await execProgram(process.execPath, ['-e', 'process.exit(4)']);
  assert.equal(silent.code, 4);
  const missing = await execProgram('/nonexistent/axiboard-program', []);
  assert.equal(missing.code, -1);
  assert.match(missing.stderr, /ENOENT/);
});

test('the signing probe starts the real programs when it is given none', async () => {
  const git = async () => ({ code: 0, stdout: 'false\n', stderr: '' });
  assert.equal(await createSigningProbe({ git, home: '/home/me' })(FOLDER), true);
});

test('repoFromPackage reads owner/repo from the repository field, else the homepage', () => {
  const read = (pkg) => repoFromPackage(JSON.stringify(pkg));
  assert.equal(read({ repository: 'acme/app' }), 'acme/app');
  assert.equal(read({ repository: 'github:acme/app' }), 'acme/app');
  assert.equal(read({ repository: { type: 'git', url: 'git+https://github.com/acme/app.git' } }), 'acme/app');
  assert.equal(read({ repository: { url: 'git@github.com:acme/my.app.git' } }), 'acme/my.app');
  assert.equal(read({ repository: 'https://user@github.com/acme/app/' }), 'acme/app');
  assert.equal(read({ repository: 'ssh://git@github.com/acme/app.git' }), 'acme/app');
  assert.equal(read({ homepage: 'https://github.com/acme/app' }), 'acme/app');
  assert.equal(read({ repository: 'https://gitlab.com/acme/app', homepage: 'https://github.com/acme/web' }), 'acme/web');
  assert.equal(read({ repository: { type: 'git' }, homepage: 'https://example.com' }), null);
  assert.equal(read({ repository: 7 }), null);
  assert.equal(read({}), null);
  assert.equal(read(null), null);
  assert.equal(repoFromPackage('not json'), null);
});

test('ownRepoOf reads the package.json of the app root, and is null when it cannot', () => {
  const seen = [];
  const readText = (file) => {
    seen.push(file);
    return '{"homepage":"https://github.com/acme/app"}';
  };
  assert.equal(ownRepoOf('/app', readText), 'acme/app');
  assert.deepEqual(seen, ['/app/package.json']);
  assert.equal(ownRepoOf('/app', () => { throw new Error('ENOENT'); }), null);
  assert.equal(ownRepoOf(path.resolve(__dirname, '..')), 'Axiumine/axiboard');
  assert.equal(ownRepoOf('/nonexistent/axiboard-root'), null);
});

/** What a computer has of Codex: the program found (or not), what `--version` prints, the login and the system. */
function codexOf({ find = () => '/opt/homebrew/bin/codex', answer = { code: 0, stdout: 'codex-cli 0.177.4\n', stderr: '' }, auth = 'chatgpt', platform = 'darwin' } = {}) {
  const calls = [];
  const exec = async (file, args) => { calls.push([file, args]); return answer; };
  return { status: codexStatus({ find, exec, authMode: () => auth, platform }), calls };
}

test('Codex is ready on a Mac with a version that has permission profiles and a login, either kind', async () => {
  const { status, calls } = codexOf();
  assert.deepEqual(await status, { available: true, version: '0.177.4', auth: 'chatgpt', supported: true });
  assert.deepEqual(calls, [['/opt/homebrew/bin/codex', ['--version']]]);
  assert.deepEqual(await codexOf({ auth: 'apikey' }).status, { available: true, version: '0.177.4', auth: 'apikey', supported: true });
  assert.equal((await codexOf({ answer: { code: 0, stdout: 'codex-cli 1.0.0', stderr: '' } }).status).supported, true);
  assert.equal((await codexOf({ answer: { code: 0, stdout: 'codex-cli 0.178.0', stderr: '' } }).status).supported, true);
  assert.equal((await codexOf({ answer: { code: 0, stdout: 'codex-cli 0.177.0', stderr: '' } }).status).supported, true);
});

test('what is missing is said: not installed, no version, an older one, another system, no login', async () => {
  assert.deepEqual(await codexOf({ find: () => null }).status, { available: false, version: null, auth: null, supported: false, why: 'Codex is not installed.' });
  const silent = await codexOf({ answer: { code: 1, stdout: '', stderr: 'boom' } }).status;
  assert.deepEqual([silent.available, silent.version, silent.supported, silent.why], [false, null, false, 'Codex did not tell its version.']);
  assert.equal((await codexOf({ answer: { code: 0, stdout: 'no number here', stderr: '' } }).status).why, 'Codex did not tell its version.');
  for (const old of ['0.176.9', '0.99.0']) {
    const found = await codexOf({ answer: { code: 0, stdout: `codex-cli ${old}`, stderr: '' } }).status;
    assert.equal(found.supported, false, old);
  }
  const older = await codexOf({ answer: { code: 0, stdout: 'codex-cli 0.170.2', stderr: '' } }).status;
  assert.deepEqual([older.available, older.version, older.supported, older.why], [true, '0.170.2', false, 'Codex 0.170.2 is older than 0.177: update it (it needs permission profiles).']);
  const linux = await codexOf({ platform: 'linux' }).status;
  assert.deepEqual([linux.available, linux.supported, linux.why], [true, false, 'Codex runs stages on macOS only for now: its sandbox is not tried elsewhere.']);
  const out = await codexOf({ auth: null }).status;
  assert.deepEqual([out.auth, out.supported, out.why], [null, false, 'Codex is not signed in: run codex login.']);
});

test('without an exec the program is really run (a name that is not there is not installed)', async () => {
  const found = await codexStatus({ find: () => process.execPath, authMode: () => 'chatgpt', platform: 'darwin' });
  assert.equal(found.available, true, 'node answers --version with a number');
  assert.equal(found.supported, true);
  const missing = await codexStatus({ find: () => '/no/such/codex', authMode: () => 'chatgpt', platform: 'darwin' });
  assert.equal(missing.available, false);
});

test('a program that ends before it reads its input gives its exit code, and the broken pipe is nobody else\'s error', async () => {
  const result = await execProgram(process.execPath, ['-e', 'process.stdin.destroy(); process.exit(3)'], { input: 'x'.repeat(4_000_000) });
  assert.equal(result.code, 3);
  await new Promise((resolve) => setTimeout(resolve, 50));
});
