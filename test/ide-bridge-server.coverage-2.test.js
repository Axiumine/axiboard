// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ide-bridge-server.ts when the files and sockets it cleans up after cannot be cleaned: a temporary file that stays, a
// CLI that cannot be closed or terminated, a server that cannot be closed, and a check that runs once it has stopped.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { waitUntil } = require('../testing/wait-until');

const { createIdeBridge } = require(srcPaths.file('ide-bridge-server'));
const { controlAddress, bridgeFiles, lineReader, line, BRIDGE_PROTOCOL } = require(srcPaths.file('ide-bridge-protocol'));

const realTerminate = WebSocket.prototype.terminate;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-bridge-cov2-'));
const silent = { info() {}, error() {} };
const bridges = new Set();
const sockets = new Set();

after(async () => {
  for (const socket of sockets) socket.terminate();
  for (const bridge of bridges) await bridge.shutdown(false);
  fs.rmSync(root, { recursive: true, force: true });
});

let n = 0;
function place() {
  const dir = path.join(root, `p${++n}`);
  fs.mkdirSync(dir);
  return { dataDir: path.join(dir, 'data'), ideDir: path.join(dir, 'ide') };
}

async function startBridge(where, extra = {}) {
  const state = { exits: 0, infos: [] };
  const bridge = createIdeBridge({
    ...where,
    version: '1.0.0',
    log: { info: (m) => state.infos.push(m), error() {} },
    exit: () => {
      state.exits += 1;
    },
    ...extra,
  });
  bridges.add(bridge);
  await bridge.start();
  return Object.assign(bridge, { state });
}

/** Axiboard's side by hand: it says hello with the secret of the info file and sends whatever the test writes. */
async function rawApp(where) {
  const info = JSON.parse(fs.readFileSync(bridgeFiles(where.dataDir).info, 'utf8'));
  const socket = net.connect(controlAddress(where.dataDir));
  sockets.add({ terminate: () => socket.destroy() });
  const messages = [];
  socket.on(
    'data',
    lineReader(
      (message) => messages.push(message),
      () => socket.destroy(),
    ),
  );
  await new Promise((resolve) => socket.once('connect', resolve));
  socket.write(line({ t: 'hello', secret: info.secret, protocol: BRIDGE_PROTOCOL, version: '1.0.0' }));
  await waitUntil(() => messages.some((m) => m.t === 'welcome'), { timeout: 5000, interval: 5 });
  return { messages, send: (message) => socket.write(line(message)), until: (check) => waitUntil(check, { timeout: 5000, interval: 5 }) };
}

async function openServer(where) {
  const app = await rawApp(where);
  app.send({ t: 'open', rid: 1, key: 'k', folders: [], basePort: 0 });
  await app.until(() => app.messages.some((m) => m.t === 'opened' || m.t === 'failed'));
  return { app, port: app.messages.find((m) => m.t === 'opened')?.port };
}

async function cli(port, token) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, 'mcp', { headers: { 'x-claude-code-ide-authorization': token } });
  sockets.add(socket);
  const replies = new Map();
  socket.on('message', (data) => {
    const m = JSON.parse(data.toString());
    replies.get(m.id)?.(m);
  });
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  return {
    socket,
    list: () =>
      new Promise((resolve) => {
        replies.set(1, resolve);
        socket.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }));
      }),
  };
}

const tokenOf = (where, port) => JSON.parse(fs.readFileSync(path.join(where.ideDir, `${port}.lock`), 'utf8')).authToken;

/** Makes the server side of every WebSocket throw from `method`; the real method is still reached through `real`. */
function breakServerSide(t, method) {
  const real = WebSocket.prototype[method];
  t.mock.method(WebSocket.prototype, method, function broken(...args) {
    if (this._isServer) throw new Error(`${method} failed`);
    return Reflect.apply(real, this, args);
  });
  return real;
}

/** Makes close() of every WebSocketServer throw, and hands the servers over to be closed for real when the test is done. */
function breakServerClose(t) {
  const real = WebSocket.WebSocketServer.prototype.close;
  const seen = [];
  t.mock.method(WebSocket.WebSocketServer.prototype, 'close', function broken() {
    seen.push(this);
    throw new Error('close failed');
  });
  t.after(() => {
    for (const wss of seen) {
      for (const client of wss.clients) realTerminate.call(client);
      real.call(wss);
    }
  });
  return seen;
}

test('an info file that cannot be written leaves its temporary file when that cannot be removed either, and the start fails', async (t) => {
  const where = place();
  const realRename = fs.renameSync;
  const realRm = fs.rmSync;
  const refusing =
    (real, what) =>
    (target, ...rest) => {
      if (String(target).endsWith('.tmp')) throw new Error(what);
      return real(target, ...rest);
    };
  t.mock.method(fs, 'renameSync', refusing(realRename, 'rename refused'));
  t.mock.method(fs, 'rmSync', refusing(realRm, 'remove refused'));
  const bridge = createIdeBridge({ ...where, version: '1.0.0', log: silent, exit() {} });
  bridges.add(bridge);
  await assert.rejects(bridge.start(), /rename refused/);
  assert.equal(
    fs.readdirSync(where.dataDir).some((name) => name.endsWith('.tmp')),
    true,
  );
});

test('a second CLI takes the server when the first cannot be closed', async (t) => {
  const where = place();
  await startBridge(where);
  const { app, port } = await openServer(where);
  const first = await cli(port, tokenOf(where, port));
  await app.until(() => app.messages.some((m) => m.t === 'cli' && m.connected));
  breakServerSide(t, 'close');
  const second = await cli(port, tokenOf(where, port));
  assert.deepEqual((await second.list()).result.tools.length > 0, true);
  assert.ok(first.socket);
});

test('closing a server whose CLI cannot be terminated, nor its socket closed, still closes it', async (t) => {
  const where = place();
  const bridge = await startBridge(where);
  const { app, port } = await openServer(where);
  await cli(port, tokenOf(where, port));
  await app.until(() => app.messages.some((m) => m.t === 'cli' && m.connected));
  breakServerSide(t, 'terminate');
  const closing = breakServerClose(t);
  app.send({ t: 'close', key: 'k' });
  await waitUntil(() => bridge.servers().length === 0, { timeout: 5000, interval: 5 });
  assert.equal(closing.length, 1, 'its socket was asked to close');
  assert.equal(fs.existsSync(path.join(where.ideDir, `${port}.lock`)), false, 'and its lock file is gone');
});

test('a server whose lock file cannot be written is closed, and an error of that closing does not hide the first', async (t) => {
  const where = place();
  await startBridge(where);
  const realOpen = fs.openSync;
  t.mock.method(fs, 'openSync', (target, ...rest) => {
    if (String(target).includes(`${path.sep}ide${path.sep}`) && String(target).endsWith('.tmp')) throw new Error('lock refused');
    return realOpen(target, ...rest);
  });
  const closing = breakServerClose(t);
  const { app } = await openServer(where);
  assert.deepEqual(
    app.messages.find((m) => m.t === 'failed'),
    { t: 'failed', rid: 1, error: 'lock refused' },
  );
  assert.equal(closing.length, 1);
});

test('the check that runs once the bridge has stopped does nothing', async (t) => {
  const where = place();
  const checks = [];
  const realSetInterval = setInterval;
  t.mock.method(globalThis, 'setInterval', (fn) => {
    checks.push(fn);
    return realSetInterval(() => {}, 60_000).unref();
  });
  const bridge = await startBridge(where, { idleMs: 0, awayMs: 0 });
  assert.equal(checks.length, 1);
  await bridge.shutdown(false);
  const before = [bridge.state.exits, bridge.state.infos.length];
  checks[0]();
  checks[0]();
  assert.deepEqual([bridge.state.exits, bridge.state.infos.length], before);
});
