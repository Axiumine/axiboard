// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fake timers, sockets, service and control core of test/opencode-mcp-host*.test.js.
const srcPaths = require('../../testing/paths');
const { EventEmitter } = require('node:events');

const { createOpencodeMcpHost } = require(srcPaths.file('opencode-mcp-host'));
const { createRpcHandler } = require(srcPaths.file('session-control-mcp'));
const { TOOLS } = require(srcPaths.file('session-control-tools'));

const APP = '/Users/demo/app';
const LINKS = { '/Users/demo/app-link': APP, '/Users/demo/app/': APP };

const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
};

function fakeTimers() {
  let now = 0;
  const pending = new Set();
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const timer = { at: now + ms, fn };
      pending.add(timer);
      return timer;
    },
    clearTimeout(timer) {
      pending.delete(timer);
    },
    /** Let what can run now run, then move the clock on, running every timer due on the way, in order. */
    async advance(ms) {
      await settle();
      const end = now + ms;
      for (;;) {
        const [next] = [...pending].filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at);
        if (!next) break;
        pending.delete(next);
        now = next.at;
        next.fn();
        await settle();
      }
      now = end;
      await settle();
    },
    count: () => pending.size,
  };
}

/** A WebSocket as `ws` has it, and the service's side of it. `onCreate` may fail it at once. */
function fakeWebSocket(onCreate = () => {}, clock = () => 0) {
  const made = [];
  class FakeSocket extends EventEmitter {
    constructor(url, options) {
      super();
      Object.assign(this, { url, options, sent: [], readyState: 0, closedWith: null, at: clock() });
      made.push(this);
      setImmediate(() => onCreate(this));
    }
    send(text) {
      this.sent.push(JSON.parse(text));
    }
    close(code = 1000) {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.closedWith = code;
      setImmediate(() => this.emit('close', code, Buffer.alloc(0)));
    }
    // The service's side
    accept() {
      this.readyState = 1;
      this.emit('open');
    }
    receive(message, isBinary = false) {
      this.emit('message', Buffer.from(typeof message === 'string' ? message : JSON.stringify(message)), isBinary);
    }
    drop(code = 1006) {
      this.readyState = 3;
      this.emit('error', new Error(`dropped with Basic secret ${code}`));
      this.emit('close', code, Buffer.alloc(0));
    }
  }
  FakeSocket.made = made;
  return FakeSocket;
}

/** `configured` has the names of the servers in each folder's configuration. */
function fakeService({ support = 'yes', configured = {}, config = {} } = {}) {
  const service = {
    up: true,
    support,
    configured,
    config,
    discovers: 0,
    queries: [],
    async discover() {
      service.discovers += 1;
      return service.up ? { ok: true, id: 'svc', version: '2.4.1', url: 'http://127.0.0.1:47971' } : { ok: false, reason: 'missing' };
    },
    async supportsClientMcp() {
      return service.support;
    },
    async request(method, path, { directory } = {}) {
      service.queries.push([method, path, directory]);
      // As OpenCode 2.4.1 and 2.4.3 answer: the configured servers in `data` (a client-mcp one is never listed).
      if (method === 'GET' && path === '/api/mcp') {
        const data = (service.configured[directory] ?? []).map((name) => ({ name, status: { status: 'connected' }, integrationID: `mcp_${name}` }));
        return { status: 200, body: { location: { directory }, data } };
      }
      // `config`: the answer of GET /api/config for a folder, { status, body } or a body for a 200.
      if (method === 'GET' && path === '/api/config' && Object.hasOwn(service.config, directory)) {
        const answer = service.config[directory];
        return Number.isInteger(answer?.status) ? answer : { status: 200, body: answer };
      }
      return { status: 404, body: null };
    },
    socket(path, params) {
      const query = Object.entries(params)
        .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
        .join('&');
      return { url: `ws://127.0.0.1:47971${path}?${query}`, headers: { Authorization: 'Basic secret' } };
    },
  };
  return service;
}

/** The control core, as the handler uses it: each call waits until the test says. */
function fakeControl() {
  const calls = [];
  return {
    calls,
    tools: () => TOOLS,
    call(callerId, name, args, { signal }) {
      return new Promise((resolve) => {
        const call = { callerId, name, args, signal, finish: (value) => resolve({ ok: true, value }) };
        signal.addEventListener('abort', () => resolve({ ok: false, error: 'The call was cancelled.' }));
        calls.push(call);
      });
    },
  };
}

function makeHost({ service = fakeService(), onCreate, callerOf } = {}) {
  const timers = fakeTimers();
  const WebSocket = fakeWebSocket(onCreate, () => timers.now());
  const control = fakeControl();
  const log = { lines: [] };
  for (const level of ['info', 'warn', 'error', 'debug']) log[level] = (...args) => log.lines.push(args.map(String).join(' '));
  const asked = [];
  const host = createOpencodeMcpHost({
    service,
    handleRpc: createRpcHandler({ control, log, appVersion: '1.2.3' }),
    callerOf:
      callerOf ??
      ((meta, folder) => {
        asked.push([meta, folder]);
        return { ok: true, callerId: meta?.['ai.opencode/sessionID'] };
      }),
    name: 'axiboard',
    WebSocket,
    realpath: (folder) => {
      if (folder.includes('gone')) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return LINKS[folder] ?? folder;
    },
    timers,
    log,
  });
  return { host, timers, WebSocket, service, control, log, asked };
}

const request = (id, method, params) => ({ jsonrpc: '2.0', id, method, ...(params && { params }) });

/** Retain APP and accept its connection; resolves the socket. */
async function connected(made, folder = APP, launchId = 'launch-1') {
  made.host.retain(folder, launchId);
  await settle();
  const socket = made.WebSocket.made.at(-1);
  socket.accept();
  await settle();
  return socket;
}

module.exports = { APP, settle, fakeService, makeHost, request, connected };
