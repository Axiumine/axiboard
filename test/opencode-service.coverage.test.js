// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/opencode-service.ts that test/opencode-service.test.js leaves out: a registration that cannot be
// read or closed, an open that fails for another reason than a missing file, a system without O_NOFOLLOW, the defaults of
// the service (the real file system, fetch, user and process check), an answer that is too long, and a path with a query.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { createOpencodeService, loopbackFetch, processAlive, isRecentVersion } = require(srcPaths.file('opencode-service'));

const STATE = '/state';
const REGISTRATION = { id: 'svc-1', version: '2.4.1', url: 'http://127.0.0.1:47971', pid: 4242, password: 'pw' };
const quiet = { info() {}, warn() {}, error() {}, debug() {} };

/** The calls of `openSync`, `fstatSync`, `readFileSync` and `closeSync`, each of which a test can make fail. */
function fakeFs({ constants = { O_RDONLY: 0, O_NOFOLLOW: 0x100 }, open, read, close } = {}) {
  const flags = [];
  return {
    flags,
    constants,
    openSync(file, mode) {
      flags.push(mode);
      if (open) throw open;
      return 7;
    },
    fstatSync: () => ({ isFile: () => true, uid: 1, mode: 0o100600, size: 10 }),
    readFileSync() {
      if (read) throw read;
      return JSON.stringify(REGISTRATION);
    },
    closeSync() {
      if (close) throw close;
    },
  };
}

const serviceOn = (files, extra = {}) =>
  createOpencodeService({
    stateHome: STATE,
    fs: files,
    uid: 1,
    log: quiet,
    isAlive: () => true,
    fetch: async () => ({ status: 200, text: async () => JSON.stringify({ pid: 4242, version: '2.4.1' }) }),
    ...extra,
  });

test('a registration that cannot be read is unreadable, and one that is not there is missing', async () => {
  assert.deepEqual(await serviceOn(fakeFs({ read: new Error('EIO') })).discover(), { ok: false, reason: 'unreadable' });
  assert.deepEqual(await serviceOn(fakeFs({ open: Object.assign(new Error('x'), { code: 'ENOTDIR' }) })).discover(), { ok: false, reason: 'missing' });
  assert.deepEqual(await serviceOn(fakeFs({ open: Object.assign(new Error('x'), { code: 'EACCES' }) })).discover(), { ok: false, reason: 'unsafe' });
});

test('a registration whose file cannot be closed is still used; without O_NOFOLLOW the file is opened for reading only', async () => {
  const files = fakeFs({ close: new Error('EBADF'), constants: { O_RDONLY: 0 } });
  const found = serviceOn(files);
  assert.equal((await found.discover()).ok, true);
  assert.deepEqual(files.flags, [0]);
  assert.equal(found.serviceId(), 'svc-1');
  assert.equal(serviceOn(fakeFs({ open: new Error('x') })).serviceId(), null);
});

test('a path that has a query gets the folder after it, and a service that stopped is not asked', async () => {
  const asked = [];
  let alive = true;
  const found = serviceOn(fakeFs(), {
    isAlive: () => alive,
    fetch: async (url) => {
      asked.push(url);
      return { status: 200, text: async () => JSON.stringify({ pid: 4242, version: '2.4.1' }) };
    },
  });
  await found.request('GET', '/api/mcp?x=1', { directory: '/a b' });
  await found.request('GET', '/api/mcp');
  assert.deepEqual(
    asked.slice(1).map((url) => new URL(url).search),
    ['?x=1&location[directory]=%2Fa%20b', ''],
  );
  alive = false;
  assert.deepEqual(await found.request('GET', '/api/mcp'), { status: 0, body: null });
  assert.equal(found.socket('/ws', {}), null);
});

test('a service that stops between the check and the request is not asked', async () => {
  // The calls of isAlive: discover (2), then the request: current (3) and the question itself (4).
  let calls = 0;
  const found = serviceOn(fakeFs(), { isAlive: () => ++calls !== 4 });
  assert.equal((await found.discover()).ok, true);
  assert.deepEqual(await found.request('GET', '/api/mcp'), { status: 0, body: null });
});

test('what is no version is not a recent one', () => {
  assert.equal(isRecentVersion(null), false);
  assert.equal(isRecentVersion(undefined), false);
  assert.equal(isRecentVersion('v2.4.1'), true);
});

test('by default the service uses the real file system, fetch, user and process check', async (t) => {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-service-cov-'));
  t.after(() => fs.rmSync(state, { recursive: true, force: true }));
  const getuid = process.getuid;
  t.after(() => {
    process.getuid = getuid;
  });
  assert.deepEqual(await createOpencodeService({ stateHome: state }).discover(), { ok: false, reason: 'missing' });
  // A system without user ids (Windows): the file's owner is not checked.
  process.getuid = undefined;
  const folder = path.join(state, 'opencode');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'service.json'), JSON.stringify({ ...REGISTRATION, pid: 2 ** 22 + 5, url: 'http://127.0.0.1:1' }), { mode: 0o600 });
  assert.deepEqual(await createOpencodeService({ stateHome: state, log: quiet }).discover(), { ok: false, reason: 'gone' });
});

test('processAlive: this process is alive, a number that is no pid is not, and the check can be replaced', () => {
  assert.equal(processAlive(process.pid), true);
  assert.equal(processAlive(0), false);
  assert.equal(processAlive('1'), false);
  assert.equal(
    processAlive(5, () => {
      throw new Error('ESRCH');
    }),
    false,
  );
  const signals = [];
  assert.equal(
    processAlive(5, (pid, signal) => signals.push([pid, signal])),
    true,
  );
  assert.deepEqual(signals, [[5, 0]]);
});

test('an answer longer than 1 MiB is not read: the request fails', async (t) => {
  const server = http.createServer((request, response) => {
    response.writeHead(200);
    response.end(Buffer.alloc(1024 * 1024 + 10, 97));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  await assert.rejects(loopbackFetch(`http://127.0.0.1:${server.address().port}/api/info`), /too long|socket hang up|aborted|ECONNRESET/);
});
