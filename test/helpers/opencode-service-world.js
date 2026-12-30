// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What opencode-service.test.js and opencode-service-cache.test.js share.

const srcPaths = require('../../testing/paths');

const service = require(srcPaths.file('opencode-service'));

const { createOpencodeService, loopbackFetch, isRecentVersion, MIN_VERSION } = service;

const UID = 501;
const STATE = '/Users/demo/.local/state';
const FILE = `${STATE}/opencode/service.json`;
// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_password -- a made-up password of the fake OpenCode service of these tests
const PASSWORD = 'pw-0f9e8d7c6b5a';
const CREDENTIALS = `opencode:${PASSWORD}`;
const BASIC = `Basic ${Buffer.from(CREDENTIALS).toString('base64')}`;
const REGISTRATION = { id: 'svc-1', version: '2.4.1', url: 'http://127.0.0.1:47971', pid: 4242, password: PASSWORD };

/** Files as `openSync` with O_NOFOLLOW, `fstatSync` and `readFileSync` see them: path → { text, mode, uid, kind }. */
function fakeFs(files) {
  const open = new Map();
  let next = 10;
  const constants = { O_RDONLY: 0, O_NOFOLLOW: 0x100 };
  const fail = (code) => {
    throw Object.assign(new Error(`${code}: ${FILE}`), { code });
  };
  return {
    files,
    constants,
    openSync(file, flags) {
      const entry = files[file];
      if (!entry) fail('ENOENT');
      if (entry.kind === 'link' && flags & constants.O_NOFOLLOW) fail('ELOOP');
      next += 1;
      open.set(next, entry);
      return next;
    },
    fstatSync(fd) {
      const entry = open.get(fd);
      return {
        isFile: () => (entry.kind ?? 'file') !== 'dir',
        uid: entry.uid ?? UID,
        mode: 0o100000 | (entry.mode ?? 0o600),
        size: Buffer.byteLength(entry.text ?? ''),
      };
    },
    readFileSync: (fd) => open.get(fd).text,
    closeSync(fd) {
      open.delete(fd);
    },
    stillOpen: () => open.size,
  };
}

const registered = (changes = {}, file = {}) => ({ [FILE]: { text: JSON.stringify({ ...REGISTRATION, ...changes }), ...file } });

/** A fake fetch: `answer(method, pathAndQuery, init)` gives { status, body }, or an error to throw. */
function fakeFetch(answer) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, ...init });
    const target = new URL(url);
    const reply = await answer(init.method, target.pathname + target.search, init);
    if (reply instanceof Error) throw reply;
    const text = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? null);
    return { status: reply.status, text: async () => text };
  };
  fetch.calls = calls;
  return fetch;
}

/** The service as it answers when it runs as registered. `route` is the status of the route's check. */
const running =
  ({ pid = REGISTRATION.pid, version = REGISTRATION.version, route = 400, password = PASSWORD } = {}) =>
  (method, at, init) => {
    const credentials = `opencode:${password}`;
    if (init.headers.Authorization !== `Basic ${Buffer.from(credentials).toString('base64')}`) return { status: 401 };
    if (at === '/api/info') return { status: 200, body: { pid, version, name: 'opencode' } };
    if (at.startsWith('/api/experimental/client-mcp')) return { status: route, body: { error: 'x' } };
    return { status: 200, body: { method, at, body: init.body ? JSON.parse(init.body) : null } };
  };

/** `isAlive` says which pids run as this user (process.kill(pid, 0)); the registered one does, by default. */
function serviceWith({ files = registered(), answer = running(), uid = UID, isAlive = () => true } = {}) {
  const log = { lines: [] };
  for (const level of ['info', 'warn', 'error', 'debug']) log[level] = (...args) => log.lines.push(args.map(String).join(' '));
  const fsFake = fakeFs(files);
  const fetch = fakeFetch(answer);
  const made = createOpencodeService({ stateHome: STATE, fs: fsFake, fetch, uid, log, isAlive });
  return { service: made, fetch, log, fs: fsFake };
}

module.exports = { service, createOpencodeService, MIN_VERSION, isRecentVersion, loopbackFetch, UID, FILE, PASSWORD, BASIC, REGISTRATION, fakeFs, registered, fakeFetch, running, serviceWith };
