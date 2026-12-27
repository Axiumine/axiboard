// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/opencode-mcp-host.ts that test/opencode-mcp-host.test.js leaves out: a WebSocket that cannot even
// be made (the connection is tried again), a folder released before the service answered, and a closed host.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createOpencodeMcpHost } = require(srcPaths.file('opencode-mcp-host'));

const APP = '/Users/demo/app';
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

/** A WebSocket that throws for the first `failures` it is asked for. */
function fakeWebSocket(failures) {
  const made = [];
  let refused = 0;
  class FakeSocket extends EventEmitter {
    constructor(url) {
      super();
      if (refused < failures) {
        refused += 1;
        throw new Error('Invalid URL');
      }
      Object.assign(this, { url, sent: [], readyState: 0 });
      made.push(this);
    }
    close() {
      this.readyState = 3;
    }
  }
  FakeSocket.made = made;
  return FakeSocket;
}

function makeHost({ failures = 0, request, handleRpc = async () => null, realpath = (folder) => folder } = {}) {
  const timers = fakeTimers();
  const WebSocket = fakeWebSocket(failures);
  const service = {
    discover: async () => ({ ok: true, id: 'svc' }),
    supportsClientMcp: async () => 'yes',
    request: request ?? (async () => ({ status: 200, body: { data: [] } })),
    socket: (path, params) => ({ url: `ws://127.0.0.1:1${path}?name=${params.name}`, headers: {} }),
  };
  const log = { info() {}, warn() {}, error() {}, debug() {} };
  const host = createOpencodeMcpHost({
    service,
    handleRpc,
    callerOf: () => ({ ok: true, callerId: 'a' }),
    name: 'axiboard',
    WebSocket,
    realpath,
    timers,
    log,
  });
  return { host, timers, WebSocket };
}

test('a WebSocket that cannot be made is tried again 100 ms later', async () => {
  const made = makeHost({ failures: 1 });
  made.host.retain(APP, 'launch-1');
  await settle();
  assert.equal(made.WebSocket.made.length, 0);
  assert.equal(made.timers.count(), 1, 'the next try is waiting');
  await made.timers.advance(100);
  assert.equal(made.WebSocket.made.length, 1);
  assert.equal(new URL(made.WebSocket.made[0].url).searchParams.get('name'), 'axiboard');
});

test('a folder released before the service answered gets no connection, and a host that is closed makes none', async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const made = makeHost({
    request: async () => {
      await gate;
      return { status: 200, body: { data: [] } };
    },
  });
  made.host.retain(APP, 'launch-1');
  await settle();
  made.host.release(APP, 'launch-1');
  await made.timers.advance(60_000);
  release();
  await settle();
  assert.equal(made.WebSocket.made.length, 0);
  made.host.close();
  assert.equal(made.host.retain(APP, 'launch-2'), null);
  await settle();
  assert.equal(made.WebSocket.made.length, 0);
});

const { hasServerIn } = require(srcPaths.file('opencode-mcp-host'));

test('whether a folder has a server of a name: by the list OpenCode keeps, by its configuration, or not known when the list cannot be read', async () => {
  const answers = (list, config) => ({
    request: async (_method, route) => (route === '/api/mcp' ? list : config),
  });
  const listed = { status: 200, body: { data: [{ name: 'axiboard' }] } };
  const empty = { status: 200, body: { data: [] } };
  assert.equal(await hasServerIn(answers(listed, { status: 404 }), '/app', 'axiboard'), true);
  assert.equal(await hasServerIn(answers(empty, { status: 200, body: [{ info: { mcp: { servers: { axiboard: {} } } } }] }), '/app', 'axiboard'), true);
  assert.equal(await hasServerIn(answers(empty, { status: 200, body: [] }), '/app', 'axiboard'), false);
  assert.equal(await hasServerIn(answers(empty, { status: 500 }), '/app', 'axiboard'), false);
  assert.equal(await hasServerIn(answers({ status: 500 }, empty), '/app', 'axiboard'), null);
  assert.equal(await hasServerIn(answers({ status: 200, body: { nothing: true } }, empty), '/app', 'axiboard', { strict: true }), null);
  assert.equal(await hasServerIn(answers({ status: 200, body: { nothing: true } }, empty), '/app', 'axiboard'), false);
  assert.equal(await hasServerIn(answers({ status: 200, body: null }, empty), '/app', 'axiboard', { strict: true }), null);
});

test('what is no handler answers nothing, and a folder that is not there is not ready and has no name', async () => {
  const realpath = (folder) => {
    if (folder === '/gone') throw new Error('ENOENT');
    return folder;
  };
  const made = makeHost({ handleRpc: null, realpath });
  made.host.retain(APP, 'launch-1');
  await settle();
  const [socket] = made.WebSocket.made;
  const sent = [];
  socket.send = (text) => sent.push(text);
  socket.emit('open');
  socket.emit('message', Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })), false);
  await settle();
  assert.deepEqual(sent, []);
  assert.equal(await made.host.ready('/gone'), false);
  assert.equal(made.host.serverName('/gone'), null);
  made.host.close();
});
