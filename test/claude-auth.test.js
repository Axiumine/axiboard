// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Characterization of claude-auth: where the credentials are read from, what
// the usage endpoint is sent and how its answers are mapped. Written on the
// JS version before the TypeScript port; the assertions are its outputs.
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
const realFetch = global.fetch;
const realConsoleError = console.error;
let tmp;
let prevConfigDir;
let execCalls;

// A fresh copy of the module, with execFile replaced before it is loaded.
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

const noKeychain = () => {
  throw new Error('The specified item could not be found in the keychain.');
};

function writeCreds(obj) {
  fs.writeFileSync(path.join(tmp, '.credentials.json'), JSON.stringify(obj));
}

function fakeFetch(reply) {
  const calls = [];
  global.fetch = async (url, opts) => {
    calls.push({ url, opts });
    return reply();
  };
  return calls;
}

function jsonResponse(status, body, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    statusText: `status ${status}`,
    headers: { get: (k) => headers[k.toLowerCase()] ?? null },
    json: async () => body,
  };
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-auth-'));
  prevConfigDir = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = tmp;
  console.error = () => {};
});

afterEach(() => {
  childProcess.execFile = realExecFile;
  global.fetch = realFetch;
  console.error = realConsoleError;
  if (prevConfigDir === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = prevConfigDir;
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the config dir is CLAUDE_CONFIG_DIR, or ~/.claude without it', () => {
  const { getConfigDir } = load(noKeychain);
  assert.equal(getConfigDir(), tmp);
  delete process.env.CLAUDE_CONFIG_DIR;
  assert.equal(getConfigDir(), path.join(os.homedir(), '.claude'));
});

test('the token comes from .credentials.json when the keychain has none', async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok-file', refreshToken: 'r' } });
  const { getOAuthToken } = load(noKeychain);
  assert.deepEqual(await getOAuthToken(), { accessToken: 'tok-file', refreshToken: 'r' });
});

test('no keychain entry and no file reads as no token', async () => {
  const { getOAuthToken } = load(noKeychain);
  assert.equal(await getOAuthToken(), null);
});

test('credentials without claudeAiOauth read as no token', async () => {
  writeCreds({ other: 1 });
  const { getOAuthToken } = load(noKeychain);
  assert.equal(await getOAuthToken(), null);
});

test('a malformed credentials file reads as no token', async () => {
  fs.writeFileSync(path.join(tmp, '.credentials.json'), '{not json');
  const { getOAuthToken } = load(noKeychain);
  assert.equal(await getOAuthToken(), null);
});

test('on macOS the keychain comes first, under a service name hashed from CLAUDE_CONFIG_DIR', { skip: process.platform !== 'darwin' }, async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok-file' } });
  const { getOAuthToken } = load(() => ' {"claudeAiOauth":{"accessToken":"tok-keychain"}}\n');
  assert.deepEqual(await getOAuthToken(), { accessToken: 'tok-keychain' });
  assert.equal(execCalls.length, 1);
  const [cmd, args, opts] = execCalls[0];
  const hash = crypto.createHash('sha256').update(tmp).digest('hex').substring(0, 8);
  const user = process.env.USER || os.userInfo().username;
  assert.equal(cmd, '/usr/bin/security');
  assert.deepEqual(args, ['find-generic-password', '-a', user, '-w', '-s', `Claude Code-credentials-${hash}`]);
  assert.deepEqual(opts, { encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL' });
});

test('on macOS without CLAUDE_CONFIG_DIR the service name has no hash', { skip: process.platform !== 'darwin' }, async () => {
  delete process.env.CLAUDE_CONFIG_DIR;
  const { getOAuthToken } = load(() => '{"claudeAiOauth":{"accessToken":"k"}}');
  assert.deepEqual(await getOAuthToken(), { accessToken: 'k' });
  assert.equal(execCalls[0][1][5], 'Claude Code-credentials');
});

test('without a token fetchUsage does not call the API', async () => {
  const calls = fakeFetch(() => jsonResponse(200, {}));
  const { fetchUsage, fetchAndTransformUsage } = load(noKeychain);
  assert.equal(await fetchUsage(), null);
  assert.deepEqual(await fetchAndTransformUsage(), { _error: true, message: 'Could not fetch usage (no token or API error)' });
  assert.equal(calls.length, 0);
});

test('fetchUsage sends the token and the beta headers to the usage endpoint', async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok' } });
  const calls = fakeFetch(() => jsonResponse(200, { five_hour: { utilization: 1 } }));
  const { fetchUsage } = load(noKeychain);
  assert.deepEqual(await fetchUsage(), { five_hour: { utilization: 1 } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.anthropic.com/api/oauth/usage');
  assert.deepEqual(calls[0].opts.headers, {
    Authorization: 'Bearer tok',
    'Content-Type': 'application/json',
    'User-Agent': 'claude-code/2.1.74',
    'anthropic-beta': 'oauth-2025-04-20',
  });
  assert.ok(calls[0].opts.signal instanceof AbortSignal);
});

test('a 429 is reported as rate limited with its retry-after', async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok' } });
  fakeFetch(() => jsonResponse(429, null, { 'retry-after': '42' }));
  const { fetchUsage, fetchAndTransformUsage } = load(noKeychain);
  assert.deepEqual(await fetchUsage(), { _rateLimited: true, retryAfterSeconds: 42 });
  assert.deepEqual(await fetchAndTransformUsage(), { _rateLimited: true, retryAfterSeconds: 42 });
});

test('a 429 without retry-after waits 0 seconds', async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok' } });
  fakeFetch(() => jsonResponse(429, null));
  const { fetchUsage } = load(noKeychain);
  assert.deepEqual(await fetchUsage(), { _rateLimited: true, retryAfterSeconds: 0 });
});

test('another API error is no usage', async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok' } });
  fakeFetch(() => jsonResponse(500, null));
  const { fetchUsage, fetchAndTransformUsage } = load(noKeychain);
  assert.equal(await fetchUsage(), null);
  assert.deepEqual(await fetchAndTransformUsage(), { _error: true, message: 'Could not fetch usage (no token or API error)' });
});

test('a thrown fetch error becomes an error result with its message', async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok' } });
  fakeFetch(() => {
    throw new Error('network down');
  });
  const { fetchAndTransformUsage } = load(noKeychain);
  assert.deepEqual(await fetchAndTransformUsage(), { _error: true, message: 'network down' });
});

test('the flat buckets and the limits rows are mapped, percentages floored', async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok' } });
  fakeFetch(() =>
    jsonResponse(200, {
      five_hour: { utilization: 12.9 },
      seven_day: { utilization: 40.2 },
      seven_day_sonnet: null,
      seven_day_opus: { utilization: null },
      limits: [{ kind: 'session', percent: 12.9 }, { kind: 'weekly_all', percent: 40.2, severity: 'warning' }, { kind: 'weekly_model', percent: 3.7, scope: { model: { display_name: 'Opus' } } }, { kind: 'weekly_other', percent: 1 }, { kind: 'skipped', percent: null }, null],
    }),
  );
  const { fetchAndTransformUsage } = load(noKeychain);
  assert.deepEqual(await fetchAndTransformUsage(), {
    session: 12,
    weekAll: 40,
    limits: [
      { kind: 'session', label: 'Current session', model: null, percent: 12, reset: null, severity: 'normal' },
      { kind: 'weekly_all', label: 'Week (all models)', model: null, percent: 40, reset: null, severity: 'warning' },
      { kind: 'weekly_model', label: 'Week (Opus)', model: 'Opus', percent: 3, reset: null, severity: 'normal' },
      { kind: 'weekly_other', label: 'Week', model: null, percent: 1, reset: null, severity: 'normal' },
    ],
  });
});

test('the legacy keys are backfilled from limits, resets included', async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok' } });
  const at = new Date(Date.now() + 2 * 3600 * 1000);
  at.setMinutes(0, 0, 0);
  fakeFetch(() =>
    jsonResponse(200, {
      limits: [
        { kind: 'session', percent: 5, resets_at: at.toISOString() },
        { kind: 'weekly_all', percent: 9 },
      ],
    }),
  );
  const { fetchAndTransformUsage } = load(noKeychain);
  const usage = await fetchAndTransformUsage();
  assert.equal(usage.session, 5);
  assert.equal(usage.weekAll, 9);
  assert.equal(usage.weekAllReset, undefined);
  assert.equal(typeof usage.sessionReset, 'string');
  assert.equal(usage.sessionReset, usage.limits[0].reset);
  assert.match(usage.sessionReset, /^(tomorrow at )?\d{1,2}(am|pm) \(.*\)$/);
});

test('flat bucket resets are formatted, from seconds, milliseconds or ISO strings', async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok' } });
  const far = new Date(2031, 0, 15, 14, 30, 0);
  fakeFetch(() =>
    jsonResponse(200, {
      five_hour: { utilization: 1, resets_at: Math.floor(far.getTime() / 1000) },
      seven_day: { utilization: 2, resets_at: far.getTime() },
      seven_day_sonnet: { utilization: 3, resets_at: far.toISOString() },
      seven_day_opus: { utilization: 4, resets_at: 'not a date' },
    }),
  );
  const { fetchAndTransformUsage } = load(noKeychain);
  const usage = await fetchAndTransformUsage();
  assert.match(usage.sessionReset, /^Jan 15 at 2:30pm \(.*\)$/);
  assert.equal(usage.weekAllReset, usage.sessionReset);
  assert.equal(usage.weekSonnetReset, usage.sessionReset);
  assert.equal(usage.weekOpusReset, null);
  assert.deepEqual([usage.session, usage.weekAll, usage.weekSonnet, usage.weekOpus], [1, 2, 3, 4]);
});

test('an empty answer maps to an empty object', async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok' } });
  fakeFetch(() => jsonResponse(200, {}));
  const { fetchAndTransformUsage } = load(noKeychain);
  assert.deepEqual(await fetchAndTransformUsage(), {});
});

test('a row of limits with no kind keeps a null kind, and a weekly_all row with a reset backfills the reset too', async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok' } });
  const at = new Date(Date.now() + 2 * 3600 * 1000);
  at.setMinutes(0, 0, 0);
  fakeFetch(() =>
    jsonResponse(200, {
      limits: [{ percent: 3.7 }, { kind: 'weekly_all', percent: 9, resets_at: at.toISOString() }],
    }),
  );
  const { fetchAndTransformUsage } = load(noKeychain);
  const usage = await fetchAndTransformUsage();
  assert.equal(usage.limits[0].kind, null);
  assert.equal(usage.limits[0].label, 'Week');
  assert.equal(usage.limits[0].percent, 3);
  assert.equal(usage.weekAll, 9);
  assert.equal(typeof usage.weekAllReset, 'string');
  assert.equal(usage.weekAllReset, usage.limits[1].reset);
});

test('an answer that is JSON but empty of content (false) maps to an empty object', async () => {
  writeCreds({ claudeAiOauth: { accessToken: 'tok' } });
  fakeFetch(() => jsonResponse(200, false));
  const { fetchAndTransformUsage } = load(noKeychain);
  assert.deepEqual(await fetchAndTransformUsage(), {});
});

test('transformUsageAnswer shows an answer of the usage endpoint as the status bar reads it, without asking', () => {
  const { transformUsageAnswer } = load(noKeychain);
  assert.deepEqual(transformUsageAnswer(null), { _error: true, message: 'Could not fetch usage (no token or API error)' });
  assert.deepEqual(transformUsageAnswer({ _rateLimited: true, retryAfterSeconds: 9 }), { _rateLimited: true, retryAfterSeconds: 9 });
  assert.equal(transformUsageAnswer({ five_hour: { utilization: 42.7, resets_at: null } }).session, 42);
  assert.equal(execCalls.length, 0, 'nothing was asked of the keychain');
});

test('a folder written with and without the final slash finds the keychain entry of either spelling', async (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  t.after(() => Object.defineProperty(process, 'platform', platform));
  const serviceOf = (dir) => `Claude Code-credentials-${crypto.createHash('sha256').update(dir).digest('hex').slice(0, 8)}`;
  const absent = () => {
    throw Object.assign(new Error('not found'), { code: 44 });
  };
  const entryOf = (dir) => (_file, args) => (args.at(-1) === serviceOf(dir) ? JSON.stringify({ claudeAiOauth: { accessToken: dir } }) : absent());
  for (const [written, kept] of [
    [tmp, `${tmp}/`],
    [`${tmp}/`, tmp],
  ]) {
    const { getOAuthToken } = load(entryOf(kept));
    assert.deepEqual(await getOAuthToken(written), { accessToken: kept });
    assert.equal(execCalls.length, 2);
  }
  // Neither has one: the file is read, as before.
  writeCreds({ claudeAiOauth: { accessToken: 'tok-file' } });
  assert.deepEqual(await load(absent).getOAuthToken(tmp), { accessToken: 'tok-file' });
  // A keychain that does not answer is asked once: a second question would be a second dialog.
  await load(noKeychain).getOAuthToken(tmp);
  assert.equal(execCalls.length, 1);
});
