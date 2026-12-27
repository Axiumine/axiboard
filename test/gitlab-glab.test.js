// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/glab.ts: which glab runs, the environment it runs in, the real runner (a fake `glab` that is a
// script: its answer, its exit code, an answer that is too long, one that does not come, one that cannot be started,
// and none installed) and the words of a failure, from what the real glab 1.140 wrote.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const glab = require(srcPaths.file('src/main/gitlab/glab'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitlab-glab-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const saved = process.env.AXIBOARD_GLAB;
after(() => {
  if (saved === undefined) delete process.env.AXIBOARD_GLAB;
  else process.env.AXIBOARD_GLAB = saved;
  glab.init({});
});

/** A `glab` for the runner: a script that does what its first argument says. */
function writeFakeGlab() {
  const file = path.join(dir, 'glab');
  fs.writeFileSync(
    file,
    `#!${process.execPath}
const mode = process.argv[2];
if (mode === 'echo') {
  let input = '';
  process.stdin.on('data', (chunk) => { input += chunk; });
  process.stdin.on('end', () => {
    process.stdout.write(JSON.stringify({ args: process.argv.slice(3), input, env: [process.env.GLAB_NO_PROMPT, process.env.GLAB_SEND_TELEMETRY, process.env.GLAB_CHECK_UPDATE], cwd: process.cwd() }));
    process.stderr.write('a warning');
    process.exit(3);
  });
} else if (mode === 'bytes') {
  process.stdout.write(Buffer.from([0x50, 0x4b, 0x00, 0xff, 0xfe, 0x0a]));
  if (process.argv[3] === 'fail') { process.stderr.write('glab: 404 Not Found (HTTP 404)'); process.exit(1); }
} else if (mode === 'flood') {
  const chunk = Buffer.alloc(1024 * 1024, 97);
  const write = () => { for (let i = 0; i < 80; i++) if (!process.stdout.write(chunk)) return process.stdout.once('drain', write); };
  process.stdout.on('error', () => process.exit(0));
  write();
} else if (mode === 'hang') {
  setInterval(() => {}, 1000);
}
`,
    { mode: 0o755 },
  );
  return file;
}

test('the real runner starts glab with the args and the input, in a clean environment, and tells the exit code, both outputs and the glab that ran', async () => {
  process.env.AXIBOARD_GLAB = writeFakeGlab();
  glab.init({});
  const result = await glab.runGlab(['echo', 'api', 'x'], { input: 'the input', env: { EXTRA: '1' } });
  assert.equal(result.code, 3);
  assert.equal(result.stderr, 'a warning');
  const said = JSON.parse(result.stdout);
  assert.deepEqual({ args: said.args, input: said.input, env: said.env }, { args: ['api', 'x'], input: 'the input', env: ['1', 'false', 'false'] });
  assert.equal(fs.realpathSync(said.cwd), fs.realpathSync(os.tmpdir()));
  assert.deepEqual(result.glab, { path: process.env.AXIBOARD_GLAB, source: 'override' });
  assert.equal(JSON.parse((await glab.runGlab(['echo'])).stdout).input, '');
});

test('with `binary` the real runner also gives stdout as bytes, and as text only after a failure', async () => {
  process.env.AXIBOARD_GLAB = writeFakeGlab();
  glab.init({});
  const done = await glab.runGlab(['bytes'], { binary: true });
  assert.deepEqual([...done.data], [0x50, 0x4b, 0x00, 0xff, 0xfe, 0x0a]);
  assert.deepEqual([done.stdout, done.code], ['', 0], 'a success is not read as text');
  const failed = await glab.runGlab(['bytes', 'fail'], { binary: true });
  assert.equal(failed.code, 1);
  assert.equal(failed.stderr, 'glab: 404 Not Found (HTTP 404)');
  assert.equal(failed.stdout.startsWith('PK'), true, 'a failure keeps the text, for the words of glabFailure');
  const plain = await glab.runGlab(['bytes']);
  assert.equal(plain.data, undefined, 'without the option there are no bytes');
  assert.equal(plain.stdout.startsWith('PK'), true);
});

test('the real runner fails when glab answers with more than the app reads, or does not answer in time', async () => {
  process.env.AXIBOARD_GLAB = writeFakeGlab();
  glab.init({});
  await assert.rejects(glab.runGlab(['flood']), /more data than the app reads/);
  await assert.rejects(glab.runGlab(['hang'], { timeoutMs: 100 }), /glab did not answer within 0 s/);
});

test('the real runner says so when glab cannot be started, or is not installed', async () => {
  const broken = path.join(dir, 'broken-glab');
  fs.writeFileSync(broken, '#!/no/such/interpreter\n', { mode: 0o755 });
  process.env.AXIBOARD_GLAB = broken;
  glab.init({});
  await assert.rejects(glab.runGlab(['echo']), (err) => err.code === 'glab-missing' && /GitLab CLI \(glab\) is needed/.test(err.message));
  // Arguments that cannot be passed to a process fail before it starts.
  process.env.AXIBOARD_GLAB = writeFakeGlab();
  await assert.rejects(glab.runGlab(['echo', 'a\0b']), (err) => err.code === 'ERR_INVALID_ARG_VALUE');
  // A file that may not be run is another failure, kept as it is.
  const locked = path.join(dir, 'locked-glab');
  fs.writeFileSync(locked, '#!/bin/sh\n', { mode: 0o644 });
  process.env.AXIBOARD_GLAB = locked;
  await assert.rejects(glab.runGlab(['echo']), (err) => err.code === 'EACCES');
  // Nothing on the computer, nothing in the app.
  process.env.AXIBOARD_GLAB = path.join(dir, 'not-there');
  glab.init({ findBinary: () => null });
  const resources = process.resourcesPath;
  process.resourcesPath = undefined;
  try {
    await assert.rejects(glab.runGlab(['echo']), (err) => err.code === 'glab-missing');
  } finally {
    process.resourcesPath = resources;
  }
});

test("a test's runner takes the place of the real one, and init({}) puts the real one back", async () => {
  glab.init({ runGlab: async (args) => ({ stdout: args.join(' '), stderr: '', code: 0 }) });
  assert.equal((await glab.runGlab(['api', 'version'])).stdout, 'api version');
  process.env.AXIBOARD_GLAB = path.join(dir, 'not-there');
  glab.init({ findBinary: () => null });
  const resources = process.resourcesPath;
  process.resourcesPath = undefined;
  try {
    await assert.rejects(glab.runGlab(['api']), (err) => err.code === 'glab-missing');
  } finally {
    process.resourcesPath = resources;
  }
});

test('locateGlab takes the override, then the installed glab, then the one in the app, and null when there is none', () => {
  const exists = (known) => (p) => known.includes(p);
  const finder = (found) => () => found;
  assert.deepEqual(glab.locateGlab({ override: '/o/glab', finder: finder('/i/glab'), resourcesPath: '/r', exists: exists(['/o/glab', '/r/bin/glab']) }), { path: '/o/glab', source: 'override' });
  assert.deepEqual(glab.locateGlab({ override: '/o/glab', finder: finder('/i/glab'), resourcesPath: '/r', exists: exists([]) }), { path: '/i/glab', source: 'installed' });
  assert.deepEqual(glab.locateGlab({ override: undefined, finder: finder(null), resourcesPath: '/r', exists: exists([path.join('/r', 'bin', 'glab')]) }), { path: path.join('/r', 'bin', 'glab'), source: 'bundled' });
  assert.deepEqual(glab.locateGlab({ override: undefined, finder: finder(null), resourcesPath: '/r', exists: exists([path.join('/r', 'bin', 'glab.exe')]), platform: 'win32' }), { path: path.join('/r', 'bin', 'glab.exe'), source: 'bundled' });
  assert.equal(glab.locateGlab({ override: undefined, finder: finder(null), resourcesPath: '/r', exists: exists([]) }), null);
  assert.equal(glab.locateGlab({ override: undefined, finder: finder(null), resourcesPath: undefined, exists: exists([]) }), null);
});

test("glab runs with no prompt, update check, telemetry or colour, and the PATH has Homebrew's folders", () => {
  const env = glab.glabEnv({ PATH: '/usr/bin', HOME: '/home/a', GLAB_CONFIG_DIR: '/kept' });
  assert.equal(env.GLAB_NO_PROMPT, '1');
  assert.equal(env.GLAB_CHECK_UPDATE, 'false');
  assert.equal(env.GLAB_SEND_TELEMETRY, 'false');
  assert.equal(env.GLAB_SHOW_WHATS_NEW, 'false');
  assert.equal(env.GLAB_COLOR, 'never');
  assert.equal(env.NO_COLOR, '1');
  assert.match(env.PATH, /^\/usr\/bin/);
  assert.match(env.PATH, /\/opt\/homebrew\/bin/);
  assert.equal(glab.glabEnv({}).PATH.includes('/opt/homebrew/bin'), true);
});

// What glab 1.140 wrote (stdout is the server's answer, stderr is "glab: <message> (HTTP <status>)").
const run = (stdout, stderr, extra = {}) => ({ stdout, stderr, code: 1, ...extra });

test('a 401 says how to sign in, with the host, and names a bundled glab in full', () => {
  const failed = run('{"message":"401 Unauthorized"}', 'glab: 401 Unauthorized (HTTP 401)\n');
  assert.deepEqual(glab.glabFailure(failed), { error: 'Sign in to GitLab: in a terminal, run glab auth login, then try again.', code: 'glab-auth' });
  assert.match(glab.glabFailure(failed, 'gitlab.com').error, /run glab auth login, then/);
  assert.match(glab.glabFailure(failed, 'git.example.com').error, /run glab auth login --hostname git\.example\.com, then/);
  const bundled = glab.glabFailure({ ...failed, glab: { path: '/app/resources/bin/glab', source: 'bundled' } }, 'git.example.com');
  assert.match(bundled.error, /run "\/app\/resources\/bin\/glab" auth login --hostname git\.example\.com, then/);
  assert.equal(glab.glabFailure({ ...failed, glab: { path: '/usr/bin/glab', source: 'installed' } }).code, 'glab-auth');
  assert.equal(glab.glabFailure(run('', 'no token found for host\n')).code, 'glab-auth');
});

test('a 403, a 404 and a 429 each have their own words and code', () => {
  assert.equal(glab.glabFailure(run('{"message":"403 Forbidden"}', 'glab: 403 Forbidden (HTTP 403)')).code, 'forbidden');
  assert.match(glab.glabFailure(run('', 'insufficient_scope')).error, /"api" scope/);
  assert.deepEqual(glab.glabFailure(run('{"message":"404 Project Not Found"}', 'glab: 404 Project Not Found (HTTP 404)\n')), { error: 'GitLab does not know this project or item, or your account cannot see it.', code: 'not-found' });
  assert.equal(glab.glabFailure(run('', 'glab: 404 Not Found (HTTP 404)')).code, 'not-found');
  assert.equal(glab.glabFailure(run('', 'glab: 429 Too Many Requests (HTTP 429)')).code, 'rate-limited');
  assert.equal(glab.glabFailure(run('Retry later', '')).code, 'rate-limited');
});

test("a host that cannot be reached says which line told so, and anything else keeps glab's first line", () => {
  const dns = glab.glabFailure(run('', '\x1b[31m ERROR \x1b[0m\n Get "https://nonexistent.invalid/api/v4/version": dial tcp: lookup nonexistent.invalid: no such host.\n'));
  assert.equal(dns.code, 'network');
  assert.match(dns.error, /^GitLab could not be reached: Get "https:\/\/nonexistent\.invalid\/api\/v4\/version": dial tcp/);
  assert.equal(glab.glabFailure(run('', 'x509: certificate signed by unknown authority')).code, 'network');
  assert.deepEqual(glab.glabFailure(run('{"errors":[{"message":"Expected NAME"}]}', 'glab: Expected NAME, actual: RCURLY\n')), { error: 'Expected NAME, actual: RCURLY', code: 'glab-failed' });
  assert.deepEqual(glab.glabFailure({ stdout: '', stderr: '', code: 7 }), { error: 'glab stopped with exit code 7', code: 'glab-failed' });
  assert.equal(glab.glabFailure({ stdout: undefined, stderr: undefined, code: 2 }).code, 'glab-failed');
});

test('a thrown error becomes a result: glab missing has its own code, any other keeps its message', () => {
  assert.deepEqual(glab.thrownFailure(Object.assign(new Error('x'), { code: 'glab-missing' })), { error: glab.GLAB_MISSING, code: 'glab-missing' });
  assert.deepEqual(glab.thrownFailure(new Error('glab did not answer within 30 s')), { error: 'glab did not answer within 30 s', code: 'glab-failed' });
  assert.deepEqual(glab.thrownFailure('plain'), { error: 'plain', code: 'glab-failed' });
  assert.deepEqual(glab.thrownFailure(null), { error: 'null', code: 'glab-failed' });
});

test('cleanGlabText drops colour codes, the glab prefix and empty lines', () => {
  assert.equal(glab.cleanGlabText('\x1b[1mglab: one\x1b[0m\n\n  glab:   two  \n'), 'one\ntwo');
  assert.equal(glab.cleanGlabText(undefined), '');
});

test('a read waits 30 s for glab, a change 2 minutes', () => {
  assert.equal(glab.READ_TIMEOUT_MS, 30_000);
  assert.equal(glab.ACTION_TIMEOUT_MS, 120_000);
});

test('the title glab boxes over an error with no HTTP status is not the message', () => {
  const refused = glab.glabFailure({ stdout: '', stderr: '   ERROR  \n          \n  error parsing --hostname: invalid hostname.   \n', code: 1 });
  assert.deepEqual(refused, { error: 'error parsing --hostname: invalid hostname.', code: 'glab-failed' });
  assert.equal(glab.cleanGlabText('ERROR\nERROR 5\n'), 'ERROR 5');
});

test('a second award of the same emoji, which GitLab answers with a 404, is said as what it is', () => {
  const failed = glab.glabFailure({ stdout: '{"message":"404 Award Emoji Name has already been taken Not Found"}', stderr: 'glab: 404 Award Emoji Name has already been taken Not Found (HTTP 404)\n', code: 1 });
  assert.deepEqual(failed, { error: 'GitLab refused it: Award Emoji Name has already been taken. Refresh to see how it stands.', code: 'glab-failed' });
  assert.equal(glab.glabFailure({ stdout: '', stderr: 'glab: 404 Project Not Found (HTTP 404)', code: 1 }).code, 'not-found', 'a plain 404 stays not-found');
});

test('"has already been taken" without a status code or a "Not Found" is kept as it is', () => {
  const failed = glab.glabFailure({ stdout: '', stderr: 'glab: Path has already been taken (HTTP 400)', code: 1 });
  assert.deepEqual(failed, { error: 'GitLab refused it: Path has already been taken (HTTP 400). Refresh to see how it stands.', code: 'glab-failed' });
});
