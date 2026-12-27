// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The IDE bridge (src/main/ide-bridge-server.ts) and Axiboard's side of it
// (ide-bridge-client.ts), in this process: the servers of the sessions from
// the base port, their lock files, the calls passed to Axiboard and back,
// what happens while Axiboard is away, a bridge that takes over another's
// servers (same ports, same tokens), the secret, and the end of a bridge.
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
const { createIdeBridgeClient } = require(srcPaths.file('ide-bridge-client'));
const { controlAddress, bridgeFiles } = require(srcPaths.file('ide-bridge-protocol'));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-bridge-'));
const silent = { info() {}, error() {}, debug() {}, warn() {} };
const bridges = new Set();
const sockets = new Set();

after(async () => {
  for (const ws of sockets) ws.terminate();
  for (const b of bridges) await b.shutdown(false);
  fs.rmSync(root, { recursive: true, force: true });
});

const until = async (check, what = 'the condition') => {
  await waitUntil(check, { interval: 5 });
  assert.ok(check(), `timed out waiting for ${what}`);
};

let n = 0;
/** A data folder and an IDE folder of their own. */
function place() {
  const dir = path.join(root, `p${++n}`);
  fs.mkdirSync(dir);
  return { dataDir: path.join(dir, 'data'), ideDir: path.join(dir, 'ide') };
}

/** A bridge in this process. */
async function startBridge(where, { version = '1.0.0', ...extra } = {}) {
  const state = { exited: false };
  const bridge = createIdeBridge({
    ...where,
    version,
    log: silent,
    exit: () => {
      state.exited = true;
      bridges.delete(bridge);
    },
    checkEveryMs: 20,
    ...extra,
  });
  bridges.add(bridge);
  const started = await bridge.start();
  return Object.assign(bridge, { state, started });
}

/** Axiboard's side; `spawn` starts a bridge (in this process) when none answers. */
function appClient(
  where,
  {
    version = '1.0.0',
    spawn = () => {
      void startBridge(where, { version });
    },
    onCall = () => {},
  } = {},
) {
  const calls = [];
  const client = createIdeBridgeClient({
    dataDir: where.dataDir,
    version,
    spawnBridge: spawn,
    log: silent,
    onCall: (key, callId, name, args) => {
      calls.push({ key, callId, name, args });
      onCall(key, callId, name, args);
    },
    startTimeoutMs: 3000,
  });
  return Object.assign(client, { calls });
}

const lockOf = (where, port) => JSON.parse(fs.readFileSync(path.join(where.ideDir, `${port}.lock`), 'utf8'));

/** Whether nothing listens on `port` now. */
async function isFree(port) {
  const server = net.createServer();
  const listens = await new Promise((resolve) => {
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => resolve(true));
  });
  if (listens) await new Promise((resolve) => server.close(resolve));
  return listens;
}

// A port of its own for each test process, inside the system's own range (32768 to 60999 on Linux): a runner's firewall
// may refuse every other loopback port.
/** A free port with the two after it. */
async function freePort() {
  for (let base = 40000 + (process.pid % 9000); ; base += 3) {
    if ((await isFree(base)) && (await isFree(base + 1)) && (await isFree(base + 2))) return base;
  }
}

/** A Claude CLI on a server, with the token of its lock file. */
async function cli(port, token) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, 'mcp', { headers: { 'x-claude-code-ide-authorization': token } });
  sockets.add(ws);
  const replies = new Map();
  let closedWith = null;
  ws.on('message', (data) => {
    const message = JSON.parse(data.toString());
    replies.get(message.id)?.(message);
  });
  ws.on('close', (code) => {
    closedWith = code;
  });
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
    ws.once('close', resolve);
  });
  let id = 0;
  const request = (method, params) => {
    const rid = ++id;
    const reply = new Promise((resolve) => replies.set(rid, resolve));
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: rid, method, params }));
    return reply;
  };
  return {
    ws,
    closed: () => closedWith,
    request,
    call: (name, args = {}) => request('tools/call', { name, arguments: args }),
  };
}

const text = (reply) => reply.result.content.map((c) => c.text).join(' ');
const later = (promise, ms = 150) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms, 'no answer'))]);

test('a server for a session: from the base port, with its lock file; the bridge answers the handshake', async () => {
  const where = place();
  const app = appClient(where);
  assert.equal(await app.start(), true);
  const base = await freePort();
  const port = await app.open('k1', ['/work/app'], base);
  assert.equal(port, base);
  const lock = lockOf(where, port);
  assert.deepEqual(
    { ...lock, authToken: typeof lock.authToken },
    {
      pid: process.pid,
      workspaceFolders: ['/work/app'],
      ideName: 'Axiboard',
      transport: 'ws',
      runningInWindows: false,
      authToken: 'string',
    },
  );
  assert.equal(fs.statSync(path.join(where.ideDir, `${port}.lock`)).mode & 0o777, 0o600);

  const claude = await cli(port, lock.authToken);
  const init = await claude.request('initialize', {});
  assert.equal(init.result.serverInfo.name, 'Axiboard');
  const list = await claude.request('tools/list', {});
  assert.deepEqual(
    list.result.tools.map((t) => t.name),
    ['openDiff', 'openFile', 'close_tab', 'closeAllDiffTabs', 'getDiagnostics'],
  );
  assert.equal((await claude.request('resources/list', {})).error.code, -32601);

  const stranger = await cli(port, 'not the token');
  await until(() => stranger.closed() === 4001, 'the stranger to be refused');
  app.disconnect();
});

test('the next session takes the next free port; one in use is passed over; the same key keeps its port', async () => {
  const where = place();
  const app = appClient(where);
  const base = await freePort();
  const busy = net.createServer();
  await new Promise((resolve) => busy.listen(base + 1, '127.0.0.1', resolve));
  try {
    const first = await app.open('a', [], base);
    const second = await app.open('b', [], base);
    assert.deepEqual([first, second], [base, base + 2]);
    assert.equal(await app.open('a', [], base), first);
  } finally {
    busy.close();
  }
  app.disconnect();
});

test('a tool call goes to Axiboard, and its answer back to the CLI', async () => {
  const where = place();
  let answer = null;
  const app = appClient(where, {
    onCall: (key, callId, name) => {
      answer = { key, callId, name };
    },
  });
  const port = await app.open('k', [], 0);
  const claude = await cli(port, lockOf(where, port).authToken);
  const reply = claude.call('openDiff', { tab_name: 'tab', new_file_contents: 'x' });
  await until(() => answer, 'the call');
  assert.equal(answer.name, 'openDiff');
  assert.deepEqual(app.calls[0].args, { tab_name: 'tab', new_file_contents: 'x' });
  app.reply('k', answer.callId, { result: { content: [{ type: 'text', text: 'DIFF_REJECTED' }] } });
  assert.equal(text(await reply), 'DIFF_REJECTED');
  const unknown = await claude.call('format');
  assert.equal(unknown.error.code, -32602);
  app.disconnect();
});

test('while Axiboard is away: a diff waits and comes again; closing its tab closes it; files and diagnostics are answered', async () => {
  const where = place();
  const app = appClient(where);
  const port = await app.open('k', [], 0);
  const claude = await cli(port, lockOf(where, port).authToken);
  app.disconnect();
  await new Promise((resolve) => setTimeout(resolve, 50));

  assert.equal(text(await claude.call('openFile', { filePath: '/x' })), 'ok');
  assert.equal(text(await claude.call('getDiagnostics', {})), '[]');
  const waiting = claude.call('openDiff', { tab_name: 'A' });
  const closing = claude.call('openDiff', { tab_name: 'B' });
  assert.equal(await later(waiting), 'no answer', 'a diff waits for Axiboard');
  assert.equal(text(await claude.call('close_tab', { tab_name: 'B' })), 'ok');
  assert.equal(text(await closing), 'TAB_CLOSED');

  // Axiboard is back: the diff that waits comes to it, and its answer goes to the CLI.
  const back = appClient(where);
  assert.equal(await back.start(), true);
  await until(() => back.calls.length === 1, 'the diff to come again');
  assert.deepEqual([back.calls[0].name, back.calls[0].args], ['openDiff', { tab_name: 'A' }]);
  back.reply('k', back.calls[0].callId, { result: { content: [{ type: 'text', text: 'FILE_SAVED' }] } });
  assert.equal(text(await waiting), 'FILE_SAVED');
  back.disconnect();
});

test('a diff Axiboard was showing when it quit is shown again by the next one; the rest is answered', async () => {
  const where = place();
  const app = appClient(where);
  const port = await app.open('k', [], 0);
  const claude = await cli(port, lockOf(where, port).authToken);
  const diff = claude.call('openDiff', { tab_name: 'A' });
  const file = claude.call('openFile', { filePath: '/x' });
  await until(() => app.calls.length === 2, 'both calls');
  app.disconnect();
  assert.equal(text(await file), 'ok', 'what Axiboard was answering when it went is answered by the bridge');
  const next = appClient(where);
  await next.start();
  await until(() => next.calls.length === 1, 'the diff to come again');
  assert.equal(next.calls[0].callId, app.calls.find((c) => c.name === 'openDiff').callId);
  next.reply('k', next.calls[0].callId, { result: { content: [{ type: 'text', text: 'TAB_CLOSED' }] } });
  assert.equal(text(await diff), 'TAB_CLOSED');
  next.disconnect();
});

test('a handover: the next bridge opens the same ports with the same tokens, and the CLI comes back', async () => {
  const where = place();
  const first = await startBridge(where);
  const app = appClient(where, { spawn: () => {} });
  await app.start();
  const port = await app.open('k', ['/w'], 0);
  const token = lockOf(where, port).authToken;
  const claude = await cli(port, token);
  app.disconnect();
  await first.shutdown(true);
  assert.equal(first.state.exited, true);
  assert.equal(lockOf(where, port).authToken, token, 'the lock file stays');
  await until(() => claude.closed() !== null, 'the CLI to see the bridge go');

  const second = await startBridge(where);
  assert.deepEqual(second.servers(), [{ key: 'k', port, folders: ['/w'], connected: false }]);
  assert.equal(lockOf(where, port).pid, process.pid);
  const again = await cli(port, token);
  assert.equal((await again.request('initialize', {})).result.serverInfo.name, 'Axiboard');
  assert.equal(fs.statSync(bridgeFiles(where.dataDir).state).mode & 0o777, 0o600);
});

test('an app of another version replaces the bridge, which hands its servers over', async () => {
  const where = place();
  const old = await startBridge(where, { version: '1.0.0' });
  const oldApp = appClient(where, { version: '1.0.0', spawn: () => {} });
  const port = await oldApp.open('k', [], 0);
  const token = lockOf(where, port).authToken;
  oldApp.disconnect();

  let spawned = null;
  const app = appClient(where, {
    version: '2.0.0',
    spawn: () => {
      void startBridge(where, { version: '2.0.0' }).then((b) => {
        spawned = b;
      });
    },
  });
  assert.equal(await app.start(), true);
  assert.equal(old.state.exited, true);
  assert.ok(spawned);
  assert.deepEqual(
    app.servers().map((s) => [s.key, s.port]),
    [['k', port]],
  );
  assert.equal(lockOf(where, port).authToken, token);
  app.disconnect();
});

test('a server closed goes with its lock file; with nothing left and nobody connected, the bridge ends', async () => {
  const where = place();
  const bridge = await startBridge(where, { idleMs: 60 });
  const app = appClient(where, { spawn: () => {} });
  const port = await app.open('k', [], 0);
  app.close('k');
  await until(() => !fs.existsSync(path.join(where.ideDir, `${port}.lock`)), 'the lock file to go');
  assert.equal(fs.existsSync(bridgeFiles(where.dataDir).state), false);
  app.disconnect();
  await until(() => bridge.state.exited, 'the bridge to end');
  assert.equal(fs.existsSync(bridgeFiles(where.dataDir).info), false);
});

test('a lock file another IDE wrote on a port is left alone', async () => {
  const where = place();
  await startBridge(where);
  const app = appClient(where, { spawn: () => {} });
  const port = await app.open('k', [], 0);
  const lock = path.join(where.ideDir, `${port}.lock`);
  fs.writeFileSync(lock, JSON.stringify({ authToken: 'of another IDE' }));
  app.close('k');
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(JSON.parse(fs.readFileSync(lock, 'utf8')).authToken, 'of another IDE');
  app.disconnect();
});

test('a wrong secret is refused; one bridge per data folder', async () => {
  const where = place();
  const bridge = await startBridge(where);
  assert.equal(bridge.started, true);
  const socket = net.connect(controlAddress(where.dataDir));
  const answers = [];
  socket.on('data', (d) => answers.push(String(d)));
  await new Promise((resolve) => socket.once('connect', resolve));
  socket.write(`${JSON.stringify({ t: 'hello', secret: 'guess', protocol: 1, version: '1.0.0' })}\n`);
  await new Promise((resolve) => socket.once('close', resolve));
  assert.deepEqual(answers, []);

  const second = await startBridge(where);
  assert.equal(second.started, false);
  bridges.delete(second);
  assert.equal(fs.statSync(bridgeFiles(where.dataDir).info).mode & 0o777, 0o600);
});
