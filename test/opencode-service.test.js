// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenCode's shared service, as Axiboard finds and checks it
// (opencode-service.js). The file system and fetch are fakes; only the last
// tests, about proxies, open real connections, on 127.0.0.1.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { serviceWith, BASIC, REGISTRATION, fakeFetch, running, createOpencodeService, fakeFs, UID, FILE, registered, PASSWORD, service } = require('./helpers/opencode-service-world');

// --- 1. Discovery ---

test('the service is found through its registration in the state folder, and confirmed by /api/info', async () => {
  const { service, fetch, fs: files } = serviceWith();
  assert.deepEqual(await service.discover(), { ok: true, id: 'svc-1', version: '2.4.1', url: 'http://127.0.0.1:47971' });
  assert.equal(fetch.calls.length, 1);
  assert.equal(fetch.calls[0].url, 'http://127.0.0.1:47971/api/info');
  assert.equal(fetch.calls[0].method, 'GET');
  assert.equal(fetch.calls[0].headers.Authorization, BASIC);
  assert.equal(files.stillOpen(), 0, 'the file is closed');
});

test("the session shell's XDG_STATE_HOME decides where the registration is", async () => {
  const other = '/Users/demo/custom-state';
  const files = { [`${other}/opencode/service.json`]: { text: JSON.stringify(REGISTRATION) } };
  const fetch = fakeFetch(running());
  const service = createOpencodeService({ stateHome: other, fs: fakeFs(files), fetch, uid: UID, log: console, isAlive: () => true });
  assert.equal((await service.discover()).ok, true);
  const atDefault = serviceWith({ files });
  assert.deepEqual(await atDefault.service.discover(), { ok: false, reason: 'missing' });
});

test('a registration that is missing, broken, half written, a link, of another user or open to others is not used', async () => {
  const cases = {
    missing: [{}, 'missing'],
    broken: [{ [FILE]: { text: 'not json' } }, 'broken'],
    'half written': [{ [FILE]: { text: JSON.stringify(REGISTRATION).slice(0, 40) } }, 'broken'],
    'without a password': [registered({ password: '' }), 'broken'],
    'without a pid': [registered({ pid: 'x' }), 'broken'],
    'a link': [registered({}, { kind: 'link' }), 'unsafe'],
    'a folder': [registered({}, { kind: 'dir' }), 'unsafe'],
    'of another user': [registered({}, { uid: UID + 1 }), 'unsafe'],
    'mode 0o644': [registered({}, { mode: 0o644 }), 'unsafe'],
    'mode 0o640': [registered({}, { mode: 0o640 }), 'unsafe'],
    'mode 0o604': [registered({}, { mode: 0o604 }), 'unsafe'],
    'too long': [{ [FILE]: { text: JSON.stringify({ ...REGISTRATION, padding: 'x'.repeat(70_000) }) } }, 'unsafe'],
  };
  for (const [name, [files, reason]] of Object.entries(cases)) {
    const { service, fetch, fs: opened } = serviceWith({ files });
    assert.deepEqual(await service.discover(), { ok: false, reason }, name);
    assert.equal(fetch.calls.length, 0, `${name}: nothing is asked`);
    assert.equal(opened.stillOpen(), 0, `${name}: nothing stays open`);
    assert.equal(service.socket('/api/experimental/client-mcp', {}), null, name);
  }
});

test('only a loopback http address is used', async () => {
  for (const url of ['http://192.0.2.1:1', 'https://127.0.0.1:47971', 'http://example.com:47971', 'http://user:pw@127.0.0.1:47971', 'ws://127.0.0.1:47971', 'http://127.0.0.2:47971', 'http://0.0.0.0:47971', 'not a url']) {
    const { service, fetch } = serviceWith({ files: registered({ url }) });
    assert.deepEqual(await service.discover(), { ok: false, reason: 'not local' }, url);
    assert.equal(fetch.calls.length, 0, url);
  }
  for (const url of ['http://127.0.0.1:47971', 'http://localhost:47971/', 'http://[::1]:47971']) {
    const { service, fetch } = serviceWith({ files: registered({ url }) });
    assert.equal((await service.discover()).ok, true, url);
    assert.equal(new URL(fetch.calls[0].url).pathname, '/api/info');
  }
});

test('/api/info must confirm the pid and the version of the registration', async () => {
  for (const [name, answer, reason] of [
    ['another pid', running({ pid: 9999 }), 'mismatch'],
    ['another version', running({ version: '2.4.3' }), 'mismatch'],
    ['no JSON', () => ({ status: 200, body: 'hello' }), 'mismatch'],
    ['an old password', running({ password: 'new' }), 'refused'],
    ['starting', () => ({ status: 503 }), 'starting'],
    ['gone', () => Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:47971'), { code: 'ECONNREFUSED' }), 'unreachable'],
    ['another answer', () => ({ status: 500 }), 'unreachable'],
  ]) {
    const { service } = serviceWith({ answer });
    assert.deepEqual(await service.discover(), { ok: false, reason }, name);
    assert.equal(service.socket('/x'), null, `${name}: nothing to connect to`);
  }
});

test('401, 503, then 200: each discovery reads the file again', async () => {
  const files = registered({ password: 'old' });
  let status = 401;
  const { service, fetch } = serviceWith({
    files,
    answer: (method, at, init) => (status === 200 ? running()(method, at, init) : { status }),
  });
  assert.deepEqual(await service.discover(), { ok: false, reason: 'refused' });
  files[FILE].text = JSON.stringify(REGISTRATION); // the service has started again, with a new password
  status = 503;
  assert.deepEqual(await service.discover(), { ok: false, reason: 'starting' });
  status = 200;
  assert.equal((await service.discover()).ok, true);
  assert.deepEqual(
    fetch.calls.map((call) => call.headers.Authorization),
    [`Basic ${Buffer.from('opencode:old').toString('base64')}`, BASIC, BASIC],
  );
});

test('a new id, port or password is followed, and a request after a 401 asks with the new password', async () => {
  const files = registered();
  let [password, pid] = [PASSWORD, REGISTRATION.pid];
  const { service, fetch } = serviceWith({ files, answer: (...args) => running({ password, pid })(...args) });
  assert.equal((await service.discover()).ok, true);
  files[FILE].text = JSON.stringify({ ...REGISTRATION, id: 'svc-2', url: 'http://127.0.0.1:47972', pid: 4343, password: 'second' });
  [password, pid] = ['second', 4343];
  const answer = await service.request('GET', '/api/mcp', { directory: '/Users/demo/app' });
  assert.equal(answer.status, 200);
  assert.deepEqual(
    fetch.calls.map((call) => [new URL(call.url).port, new URL(call.url).pathname]),
    [
      ['47971', '/api/info'],
      ['47971', '/api/mcp'],
      ['47972', '/api/info'],
      ['47972', '/api/mcp'],
    ],
  );
  assert.deepEqual((await service.discover()).id, 'svc-2');
});

test('the service password never leaves memory: not in a log, a result, an error or a URL', async () => {
  const encoded = Buffer.from(`opencode:${PASSWORD}`).toString('base64');
  const files = registered();
  let fail = false;
  const { service, fetch, log } = serviceWith({
    files,
    answer: (method, at, init) => (fail ? new Error(`failed with ${init.headers.Authorization}`) : running()(method, at, init)),
  });
  const seen = [];
  seen.push(await service.discover());
  seen.push(await service.request('POST', '/api/session', { directory: '/Users/demo/app', body: { id: 'ses_a' } }));
  seen.push(await service.supportsClientMcp());
  fail = true;
  seen.push(await service.discover());
  seen.push(await service.request('GET', '/api/mcp'));
  files[FILE].mode = 0o644;
  seen.push(await service.discover());
  const shown = JSON.stringify([seen, log.lines, fetch.calls.map((call) => call.url)]);
  for (const secret of [PASSWORD, encoded]) assert.equal(shown.includes(secret), false);
  assert.ok(log.lines.length > 0, 'something was logged');
  assert.equal(String(Object.keys(service)), 'discover,request,supportsClientMcp,socket,serviceId');
});

test('finding the service never starts one: no process, and only GET requests', async (t) => {
  const childProcess = require('node:child_process');
  for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
    t.mock.method(childProcess, name, () => {
      throw new Error('a process was started');
    });
  }
  for (const answer of [running(), () => ({ status: 503 }), () => new Error('ECONNREFUSED')]) {
    for (const files of [{}, registered(), registered({}, { mode: 0o644 })]) {
      const { service, fetch } = serviceWith({ files, answer });
      await service.discover();
      await service.supportsClientMcp();
      assert.deepEqual(
        [...new Set(fetch.calls.map((call) => call.method))].filter((method) => method !== 'GET'),
        [],
      );
    }
  }
  const source = fs.readFileSync(srcPaths.file('opencode-service.js'), 'utf8');
  assert.equal(/child_process|service start|\bspawn\b/.test(source), false, 'the module cannot start anything');
});

test('the password goes only to the registered pid while it runs as this user: not to a port that another program may have now', async () => {
  const alive = new Map([[REGISTRATION.pid, true]]);
  const { service: found, fetch } = serviceWith({ isAlive: (pid) => alive.get(pid) ?? false });
  assert.equal((await found.discover()).ok, true);
  const asked = fetch.calls.length;
  alive.set(REGISTRATION.pid, false); // killed: its file stays, and its port may be another program's
  assert.deepEqual(await found.request('GET', '/api/mcp', { directory: '/Users/demo/app' }), { status: 0, body: null });
  assert.equal(found.socket('/api/experimental/client-mcp', {}), null);
  assert.equal(await found.supportsClientMcp(), 'unknown');
  assert.deepEqual(await found.discover(), { ok: false, reason: 'gone' });
  assert.equal(fetch.calls.length, asked, 'nothing was sent');
  const never = serviceWith({ isAlive: () => false });
  assert.deepEqual(await never.service.discover(), { ok: false, reason: 'gone' });
  assert.equal(never.fetch.calls.length, 0);
});

test("processAlive: this process is; one that ended is not; another user's (EPERM) is not", async () => {
  assert.equal(typeof service.processAlive, 'function');
  assert.equal(service.processAlive(process.pid), true);
  const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
  await once(child, 'exit');
  assert.equal(service.processAlive(child.pid), false, 'ended');
  assert.equal(service.processAlive(-1), false, 'not a pid');
  assert.equal(service.processAlive(0), false, 'not a pid');
  // What kill(pid, 0) answers, whoever runs the tests (pid 1 may be theirs, in a container).
  const answering = (code) => () => {
    throw Object.assign(new Error(code), { code });
  };
  assert.equal(service.processAlive(process.pid, answering('EPERM')), false, "another user's process");
  assert.equal(service.processAlive(process.pid, answering('ESRCH')), false, 'none');
  assert.equal(
    service.processAlive(process.pid, () => true),
    true,
  );
});

// --- 2. The route and the version ---

test('the route decides: 400 is "yes", 404 "no", anything else "unknown"', async () => {
  for (const [status, expected] of [
    [400, 'yes'],
    [404, 'no'],
    [503, 'unknown'],
    [500, 'unknown'],
    [200, 'unknown'],
  ]) {
    const { service, fetch } = serviceWith({ answer: running({ route: status }) });
    assert.equal(await service.supportsClientMcp(), expected, String(status));
    const asked = fetch.calls.at(-1);
    assert.equal(new URL(asked.url).pathname + new URL(asked.url).search, '/api/experimental/client-mcp?name=bad%20name!');
    assert.equal(asked.method, 'GET');
  }
  const { service } = serviceWith({ files: {} });
  assert.equal(await service.supportsClientMcp(), 'unknown', 'no service');
});
