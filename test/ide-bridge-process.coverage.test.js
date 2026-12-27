// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bridge's own process (src/main/ide-bridge.ts), started as Axiboard starts it: with its folders and the app
// version as arguments, a log of its own, a second one for the same data folder that gives way, a start that fails,
// and a kill that keeps the servers for the next bridge.
const srcPaths = require('../testing/paths');
const { spawnEnv } = require('../testing/spawn-env');
const { waitUntil } = require('../testing/wait-until');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { bridgeFiles } = require(srcPaths.file('ide-bridge-protocol'));
const ENTRY = srcPaths.file('ide-bridge');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-process-'));
const children = new Set();
after(() => {
  for (const child of children) child.kill('SIGKILL');
  fs.rmSync(root, { recursive: true, force: true });
});

let n = 0;
function place() {
  const dir = path.join(root, `p${++n}`);
  fs.mkdirSync(dir);
  return { dataDir: path.join(dir, 'data'), ideDir: path.join(dir, 'ide'), dir };
}

/** The bridge process: `args` after the entry file; resolves when it ends, with its code, signal and what it wrote to stderr. */
function run(args, { env = {} } = {}) {
  const child = spawn(process.execPath, [ENTRY, ...args], { env: spawnEnv({ ...process.env, ...env }), stdio: ['ignore', 'ignore', 'pipe'] });
  children.add(child);
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const ended = new Promise((resolve) =>
    child.on('close', (code, signal) => {
      children.delete(child);
      resolve({ code, signal, stderr });
    }),
  );
  return { child, ended };
}

const argsOf = (where, version = '9.9.9') => ['--data-dir', where.dataDir, '--ide-dir', where.ideDir, '--version', version];
/** The log's text, '' while there is none: the bridge removes a big one as it starts, so it can go between a look and a read. */
const logOf = (where) => {
  try {
    return fs.readFileSync(bridgeFiles(where.dataDir).log, 'utf8');
  } catch {
    return '';
  }
};
const started = (where) => waitUntil(() => logOf(where).includes('] started (pid '), { timeout: 20000, interval: 25 });

test('without an argument it names the one that is missing and ends with 2', async () => {
  const where = place();
  const { ended } = run(['--data-dir', where.dataDir, '--ide-dir', where.ideDir]);
  assert.deepEqual(await ended, { code: 2, signal: null, stderr: 'ide-bridge: --version is missing\n' });
  const noValue = run(['--data-dir']);
  assert.equal((await noValue.ended).stderr, 'ide-bridge: --data-dir is missing\n');
});

test('it starts, writes its log and its info file, and a SIGTERM ends it as a handover does', async () => {
  const where = place();
  fs.mkdirSync(where.dataDir, { recursive: true });
  const { child, ended } = run(argsOf(where));
  assert.equal(await started(where), true);
  assert.match(logOf(where), /\[info] started \(pid \d+, 0 server\(s\) kept\)/);
  assert.equal(JSON.parse(fs.readFileSync(bridgeFiles(where.dataDir).info, 'utf8')).version, '9.9.9');
  child.kill('SIGTERM');
  const end = await ended;
  assert.equal(end.code, 0);
});

test('a log over 512 KB is removed when the bridge starts, and an unreadable log does not stop it', async () => {
  const big = place();
  fs.mkdirSync(big.dataDir, { recursive: true });
  fs.writeFileSync(bridgeFiles(big.dataDir).log, 'x'.repeat(512 * 1024 + 1));
  const first = run(argsOf(big));
  assert.equal(await started(big), true);
  assert.ok(logOf(big).length < 1000, 'the old text is gone');
  first.child.kill('SIGTERM');
  await first.ended;

  const blocked = place();
  fs.mkdirSync(bridgeFiles(blocked.dataDir).log, { recursive: true });
  const second = run(argsOf(blocked));
  assert.equal(await waitUntil(() => fs.existsSync(bridgeFiles(blocked.dataDir).info), { timeout: 20000, interval: 25 }), true);
  second.child.kill('SIGTERM');
  assert.equal((await second.ended).code, 0);
});

test('a second bridge for the same data folder says so and ends with 0, leaving the first one alone', async () => {
  const where = place();
  const first = run(argsOf(where));
  assert.equal(await started(where), true);
  const second = run(argsOf(where));
  assert.equal((await second.ended).code, 0);
  assert.match(logOf(where), /another bridge already runs for this data folder/);
  assert.equal(first.child.exitCode, null);
  first.child.kill('SIGTERM');
  await first.ended;
});

test('a bridge that cannot start says why and ends with 1', async () => {
  const where = place();
  fs.mkdirSync(bridgeFiles(where.dataDir).info, { recursive: true });
  fs.writeFileSync(path.join(bridgeFiles(where.dataDir).info, 'inside'), 'x');
  const { ended } = run(argsOf(where));
  assert.equal((await ended).code, 1);
  assert.match(logOf(where), /\[error] could not start: /);
});

test('an uncaught error and an unhandled rejection are logged and do not end the bridge', async () => {
  const where = place();
  const preload = path.join(where.dir, 'preload.js');
  fs.writeFileSync(
    preload,
    `
    const timer = setInterval(() => {
      if (process.listenerCount('uncaughtException') === 0) return;
      clearInterval(timer);
      setTimeout(() => { throw new Error('boom'); }, 5);
      setTimeout(() => { Promise.reject(new Error('refused')); }, 10);
      setTimeout(() => { Promise.reject('plain text'); }, 15);
      setTimeout(() => { Promise.reject(undefined); }, 20);
    }, 5);
  `,
  );
  const { child, ended } = run(argsOf(where), { env: { NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --require=${preload}` } });
  assert.equal(await waitUntil(() => /\[error] unhandled\n/.test(logOf(where)), { timeout: 20000, interval: 25 }), true);
  assert.match(logOf(where), /\[error] unhandled: plain text/);
  assert.match(logOf(where), /\[error] uncaught: boom/);
  assert.match(logOf(where), /\[error] unhandled: refused/);
  assert.equal(child.exitCode, null);
  child.kill('SIGINT');
  assert.equal((await ended).code, 0);
});
