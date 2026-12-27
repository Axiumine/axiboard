// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-auth.ts on macOS (the platform stood in) when the Keychain is slow or
// locked: it is asked without stopping the app, with a limit, one question at
// a time, and what it could not answer is read from the credentials file.
const srcPaths = require('../testing/paths');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const childProcess = require('child_process');

const MODULE = srcPaths.file('claude-auth');
const realExecFile = childProcess.execFile;
const realPlatform = process.platform;
const realConsoleError = console.error;
let tmp;
let prevConfigDir;
let asked;
let errors;

/** A fresh copy of the module; `security` is never started: each question waits in `asked` for the test to answer it. */
function load() {
  asked = [];
  childProcess.execFile = (file, args, options, callback) => asked.push({ file, args, options, answer: callback });
  delete require.cache[require.resolve(MODULE)];
  return require(MODULE);
}

const reply = (token) => JSON.stringify({ claudeAiOauth: { accessToken: token } });
const tick = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-auth-stability-'));
  prevConfigDir = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = tmp;
  Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
  errors = [];
  console.error = (...args) => errors.push(args);
});

afterEach(() => {
  childProcess.execFile = realExecFile;
  console.error = realConsoleError;
  Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true });
  if (prevConfigDir === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = prevConfigDir;
  delete require.cache[require.resolve(MODULE)];
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a Keychain that waits for the user is waited for without blocking, and a time-out falls back on the credentials file', async () => {
  fs.writeFileSync(path.join(tmp, '.credentials.json'), reply('tok-file'));
  const { getOAuthToken } = load();
  let settled = false;
  const token = getOAuthToken().then((value) => {
    settled = true;
    return value;
  });
  await tick();
  assert.equal(asked.length, 1);
  assert.equal(asked[0].options.timeout, 10_000);
  assert.equal(asked[0].options.killSignal, 'SIGKILL');
  assert.equal(settled, false, 'the call has returned and the app goes on');
  asked[0].answer(Object.assign(new Error('Command failed: security find-generic-password'), { killed: true, signal: 'SIGKILL' }));
  assert.deepEqual(await token, { accessToken: 'tok-file' });
  assert.match(errors[0][1], /Command failed/);
});

test('asked at once for two accounts, the Keychain is asked one at a time, and twice for the same one it is asked once', async () => {
  const { getOAuthToken } = load();
  const other = path.join(tmp, 'other-account');
  const first = getOAuthToken(tmp);
  const sameAgain = getOAuthToken(tmp);
  const second = getOAuthToken(other);
  await tick();
  assert.equal(asked.length, 1, 'the second account waits for the first');
  asked[0].answer(null, reply('tok-1'));
  await tick();
  assert.equal(asked.length, 2);
  asked[1].answer(null, reply('tok-2'));
  assert.deepEqual(await Promise.all([first, sameAgain, second]), [{ accessToken: 'tok-1' }, { accessToken: 'tok-1' }, { accessToken: 'tok-2' }]);
});

test('what the Keychain failed to give is asked again at the next fetch, not remembered', async () => {
  const { getOAuthToken } = load();
  const first = getOAuthToken();
  await tick();
  asked[0].answer(new Error('User interaction is not allowed.'));
  assert.equal(await first, null);
  const second = getOAuthToken();
  await tick();
  assert.equal(asked.length, 2);
  asked[1].answer(null, reply('tok'));
  assert.deepEqual(await second, { accessToken: 'tok' });
});

test('an answer that is not JSON, and a login name that cannot be found, are logged and read as no entry', async (t) => {
  fs.writeFileSync(path.join(tmp, '.credentials.json'), reply('tok-file'));
  const { getOAuthToken } = load();
  const garbled = getOAuthToken();
  await tick();
  asked[0].answer(null, 'not json');
  assert.deepEqual(await garbled, { accessToken: 'tok-file' });
  assert.equal(errors.length, 1);
  const user = process.env.USER;
  delete process.env.USER;
  t.after(() => {
    if (user !== undefined) process.env.USER = user;
  });
  t.mock.method(os, 'userInfo', () => {
    throw new Error('no such user');
  });
  assert.deepEqual(await getOAuthToken(), { accessToken: 'tok-file' });
  assert.equal(asked.length, 1, 'no question without a name to ask for');
  assert.equal(errors.at(-1)[1], 'no such user');
});
