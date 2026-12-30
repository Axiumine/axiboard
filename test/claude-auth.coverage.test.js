// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-auth.ts on macOS (the platform stood in), where the credentials come from the Keychain first, and a usage
// bucket that cannot be mapped. test/claude-auth.test.js runs the Keychain tests on a Mac only.
const srcPaths = require('../testing/paths');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');

const MODULE = srcPaths.file('claude-auth');
const realExecFile = childProcess.execFile;
const realPlatform = process.platform;
const realConsoleError = console.error;
let tmp;
let prevConfigDir;
let prevUser;
let execCalls;
let errors;

/** A fresh copy of the module, with execFile replaced before it is loaded. */
function load(execImpl) {
  execCalls = [];
  childProcess.execFile = (file, args, options, callback) => {
    execCalls.push([file, args, options]);
    try {
      callback(null, execImpl(file, args, options));
    } catch (err) {
      callback(err);
    }
  };
  delete require.cache[require.resolve(MODULE)];
  return require(MODULE);
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-auth-cov-'));
  prevConfigDir = process.env.CLAUDE_CONFIG_DIR;
  prevUser = process.env.USER;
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
  if (prevUser === undefined) delete process.env.USER;
  else process.env.USER = prevUser;
  delete require.cache[require.resolve(MODULE)];
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('on macOS the Keychain comes first, under a service name hashed from CLAUDE_CONFIG_DIR', async () => {
  fs.writeFileSync(path.join(tmp, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'tok-file' } }));
  const { getOAuthToken } = load(() => ' {"claudeAiOauth":{"accessToken":"tok-keychain"}}\n');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- a fixture name of a test, not a credential
  process.env.USER = 'someone';
  assert.deepEqual(await getOAuthToken(), { accessToken: 'tok-keychain' });
  const [command, args, options] = execCalls[0];
  const hash = crypto.createHash('sha256').update(tmp).digest('hex').substring(0, 8);
  assert.equal(command, '/usr/bin/security');
  assert.deepEqual(args, ['find-generic-password', '-a', 'someone', '-w', '-s', `Claude Code-credentials-${hash}`]);
  assert.deepEqual(options, { encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL' });
});

test('without CLAUDE_CONFIG_DIR the service name has no hash, and without USER the account name is the login name', async () => {
  delete process.env.CLAUDE_CONFIG_DIR;
  delete process.env.USER;
  const { getOAuthToken } = load(() => '{"claudeAiOauth":{"accessToken":"k"}}');
  assert.deepEqual(await getOAuthToken(), { accessToken: 'k' });
  assert.equal(execCalls[0][1][5], 'Claude Code-credentials');
  assert.equal(execCalls[0][1][2], os.userInfo().username);
});

test('an entry the Keychain does not have is logged, and the credentials file is read instead', async () => {
  fs.writeFileSync(path.join(tmp, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'tok-file' } }));
  const { getOAuthToken } = load(() => {
    throw new Error('The specified item could not be found in the keychain.');
  });
  assert.deepEqual(await getOAuthToken(), { accessToken: 'tok-file' });
  assert.deepEqual(errors[0], ['[claude-auth] Keychain read error:', 'The specified item could not be found in the keychain.']);
});

test('a usage bucket that cannot be read is logged and left out, and the others are mapped', async () => {
  fs.writeFileSync(path.join(tmp, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'tok' } }));
  const realFetch = global.fetch;
  const body = { five_hour: { utilization: 12.9 } };
  Object.defineProperty(body, 'seven_day', {
    get() {
      throw new Error('unreadable bucket');
    },
    enumerable: true,
  });
  global.fetch = async () => ({ status: 200, ok: true, statusText: 'OK', headers: { get: () => null }, json: async () => body });
  try {
    const { fetchAndTransformUsage } = load(() => {
      throw new Error('no keychain');
    });
    const usage = await fetchAndTransformUsage();
    assert.equal(usage.session, 12);
    assert.equal(usage.weekAll, undefined);
    assert.ok(errors.some((args) => args[0] === '[claude-auth] Error mapping bucket' && args[1] === 'seven_day' && args[2] === 'unreadable bucket'));
  } finally {
    global.fetch = realFetch;
  }
});

test('a usage body that is JSON null is no usage, and no answer at all reads as an empty one', async (t) => {
  const { fetchUsage, transformUsageAnswer } = load(() => '{"claudeAiOauth":{"accessToken":"k"}}');
  t.mock.method(global, 'fetch', async () => ({ status: 200, ok: true, json: async () => null }));
  assert.equal(await fetchUsage(), null);
  assert.deepEqual(transformUsageAnswer(undefined), {});
});
