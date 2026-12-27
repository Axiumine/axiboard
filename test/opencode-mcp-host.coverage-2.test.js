// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The connection of Axiboard's tools to OpenCode's service where the other tests do not go: a folder that is tried
// again for each thing the service may not answer, a folder that goes while the service is asked, a socket that is
// no longer the folder's, a tool list that comes while another is settling, and a close that fails.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createOpencodeMcpHost, LINGER_MS } = require(srcPaths.file('opencode-mcp-host'));

const APP = '/work/app';
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
};
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

function fakeTimers() {
  let now = 0;
  const pending = new Set();
  return {
    pending,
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
  };
}

/** A host over fakes: `service` replaces what a test needs of the service, `sockets` are the WebSockets it made. */
function build(service = {}) {
  const timers = fakeTimers();
  const sockets = [];
  const handled = [];
  class FakeSocket extends EventEmitter {
    constructor() {
      super();
      Object.assign(this, { sent: [], closeCalls: 0, closedWith: null });
      sockets.push(this);
    }
    send(text) {
      this.sent.push(JSON.parse(text));
    }
    close(code) {
      this.closeCalls += 1;
      this.closedWith = code;
    }
    accept() {
      this.emit('open');
    }
    receive(message) {
      this.emit('message', Buffer.from(JSON.stringify(message)), false);
    }
    drop(code) {
      this.emit('close', code, Buffer.alloc(0));
    }
  }
  const host = createOpencodeMcpHost({
    service: {
      discover: async () => ({ ok: true }),
      supportsClientMcp: async () => 'yes',
      request: async () => ({ status: 200, body: { data: [] } }),
      socket: () => ({ url: 'ws://127.0.0.1:1/route', headers: {} }),
      ...service,
    },
    handleRpc: async (message) => {
      handled.push(message);
      return { jsonrpc: '2.0', id: message.id, result: message.method === 'tools/list' ? { tools: [] } : {} };
    },
    callerOf: () => ({ ok: true, callerId: 'caller' }),
    name: 'axiboard',
    WebSocket: FakeSocket,
    realpath: (folder) => folder,
    timers,
    log: { warn() {} },
  });
  return { host, timers, sockets, handled };
}

const toolsList = (id) => ({ jsonrpc: '2.0', id, method: 'tools/list' });

test('a folder is tried again while /api/mcp cannot answer, the route is unknown, or the service has no socket for it', async () => {
  const state = { status: 500, support: 'unknown', target: null };
  const { host, timers, sockets } = build({
    request: async () => ({ status: state.status, body: { data: [] } }),
    supportsClientMcp: async () => state.support,
    socket: () => state.target,
  });
  assert.equal(host.serverName('/never-retained'), null);
  host.retain(APP, 'launch-1');
  await settle();
  assert.equal(host.serverName(APP), null);
  assert.equal(timers.pending.size, 1, 'the route is not known: the next try waits');

  state.support = 'yes';
  await timers.advance(100);
  assert.equal(sockets.length, 0, 'the list of servers cannot be read');
  assert.equal(timers.pending.size, 1);

  state.status = 200;
  await timers.advance(100);
  assert.equal(sockets.length, 0, 'the service gave no socket');
  assert.equal(timers.pending.size, 1);

  state.target = { url: 'ws://127.0.0.1:1/route', headers: {} };
  await timers.advance(100);
  assert.equal(sockets.length, 1);
  assert.equal(host.serverName(APP), 'axiboard');
  host.close();
});

test('a folder that goes while the service is asked who it is, or whether it has the route, gets no connection', async () => {
  for (const asked of ['discover', 'supportsClientMcp']) {
    const gate = deferred();
    const { host, timers, sockets } = build({
      [asked]: async () => {
        await gate.promise;
        return asked === 'discover' ? { ok: true } : 'yes';
      },
    });
    host.retain(APP, 'launch-1');
    await settle();
    host.close();
    gate.resolve();
    await settle();
    assert.equal(sockets.length, 0, asked);
    assert.equal(timers.pending.size, 0, `${asked}: nothing is tried again`);
  }
});

test("a message of a socket that is no longer the folder's is dropped, and a cancel of an unknown request does nothing", async () => {
  const { host, timers, sockets, handled } = build();
  host.retain(APP, 'launch-1');
  await settle();
  const [first] = sockets;
  first.accept();
  first.receive({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 99 } });
  await settle();
  assert.deepEqual(handled, []);
  assert.deepEqual(first.sent, []);

  first.drop(1006);
  await timers.advance(100);
  const [, second] = sockets;
  second.accept();
  first.receive({ jsonrpc: '2.0', id: 1, method: 'ping' });
  await settle();
  assert.deepEqual(handled, []);
  assert.deepEqual(second.sent, []);
  host.close();
});

test('a tool list that comes while another is settling, or after the folder is ready, starts nothing again', async () => {
  const gate = deferred();
  let gated = false;
  const { host, timers, sockets } = build({
    request: async () => {
      if (gated) await gate.promise;
      return { status: 200, body: { data: [] } };
    },
  });
  host.retain(APP, 'launch-1');
  await settle();
  const [socket] = sockets;
  socket.accept();
  gated = true;
  socket.receive(toolsList(1));
  await settle();
  socket.receive(toolsList(2));
  await settle();
  gate.resolve();
  await timers.advance(100);
  assert.equal(await host.ready(APP), true);
  socket.receive(toolsList(3));
  await settle();
  assert.deepEqual(
    socket.sent.map((reply) => reply.id),
    [1, 2, 3],
    'each list is answered',
  );
  assert.equal(timers.pending.size, 0, 'no second wait for the service');
  host.close();
});

test('a folder whose socket was lost while its tools settle is not ready, and waits for its next socket', async () => {
  const gate = deferred();
  let gated = false;
  const { host, timers, sockets } = build({
    request: async () => {
      if (gated) await gate.promise;
      return { status: 200, body: { data: [] } };
    },
  });
  host.retain(APP, 'launch-1');
  await settle();
  const [socket] = sockets;
  socket.accept();
  gated = true;
  socket.receive(toolsList(1));
  await settle();
  socket.drop(1006);
  let ready = null;
  host.ready(APP).then((value) => {
    ready = value;
  });
  gate.resolve();
  await settle();
  assert.equal(ready, null, 'not ready, and not refused');
  assert.equal(timers.pending.size, 1, 'only the next try is waiting, not a settle');
  host.close();
  await settle();
  assert.equal(ready, false);
});

test('a folder that closes after its linger timer was taken away closes once, and a socket that will not close does not stop it', async () => {
  const { host, timers, sockets } = build();
  host.retain(APP, 'launch-1');
  await settle();
  const [socket] = sockets;
  socket.accept();
  host.release(APP, 'launch-1');
  const [linger] = [...timers.pending];
  host.close();
  assert.equal(socket.closeCalls, 1);
  linger.fn();
  assert.equal(socket.closeCalls, 1, 'a timer that fires late finds the folder gone');

  const other = build();
  other.host.retain(APP, 'launch-1');
  await settle();
  other.sockets[0].accept();
  other.sockets[0].close = () => {
    throw new Error('already closing');
  };
  other.host.release(APP, 'launch-1');
  await other.timers.advance(LINGER_MS);
  assert.equal(other.host.serverName(APP), null, 'the folder is gone');
  assert.equal(await other.host.ready(APP), false);
});
