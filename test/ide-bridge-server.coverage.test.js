// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The corners of the IDE bridge (ide-bridge-server.ts) and of its line protocol (ide-bridge-protocol.ts) that
// test/ide-bridge.test.js does not reach: calls while Axiboard is away, a CLI that sends rubbish, a socket file a
// crashed bridge left, a bridge that is left alone too long, servers that cannot be opened again, a failed write,
// and the lines of the protocol.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const WebSocket = require('ws');
const ws = WebSocket;
/** Makes `ws` export `value` as its server class: the member is read-only in its types, so it is defined, not assigned. */
const exportServerClass = (value) => Object.defineProperty(ws, 'WebSocketServer', { value });
const EventEmitter = require('node:events');
const { waitUntil } = require('../testing/wait-until');
const { lowPort } = require('./helpers/low-port');

const { createIdeBridge } = require(srcPaths.file('ide-bridge-server'));
const { createIdeBridgeClient } = require(srcPaths.file('ide-bridge-client'));
const { controlAddress, bridgeFiles, lineReader, line, MAX_LINE, BRIDGE_PROTOCOL, PORT_SPAN } = require(srcPaths.file('ide-bridge-protocol'));
const { MCP_TOOLS } = require(srcPaths.file('ide-bridge-server'));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-bridge-cov-'));
const silent = { info() {}, error() {} };
const bridges = new Set();
const sockets = new Set();
const blockers = new Set();

after(async () => {
  for (const ws of sockets) ws.terminate();
  for (const b of bridges) await b.shutdown(false);
  for (const s of blockers) s.close();
  fs.rmSync(root, { recursive: true, force: true });
});

let n = 0;
function place() {
  const dir = path.join(root, `p${++n}`);
  fs.mkdirSync(dir);
  return { dataDir: path.join(dir, 'data'), ideDir: path.join(dir, 'ide') };
}

async function startBridge(where, extra = {}) {
  const state = { exited: false };
  const bridge = createIdeBridge({
    ...where,
    version: '1.0.0',
    log: silent,
    exit: () => {
      state.exited = true;
    },
    checkEveryMs: 20,
    ...extra,
  });
  bridges.add(bridge);
  const started = await bridge.start();
  return Object.assign(bridge, { state, started });
}

function appClient(where) {
  return createIdeBridgeClient({ dataDir: where.dataDir, version: '1.0.0', spawnBridge() {}, log: silent, onCall() {}, startTimeoutMs: 3000 });
}

async function cli(port, token) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, 'mcp', { headers: { 'x-claude-code-ide-authorization': token } });
  sockets.add(ws);
  const replies = new Map();
  ws.on('message', (data) => {
    const m = JSON.parse(data.toString());
    replies.get(m.id)?.(m);
  });
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  let id = 0;
  const request = (method, params) => {
    const rid = ++id;
    const reply = new Promise((resolve) => replies.set(rid, resolve));
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: rid, method, params }));
    return reply;
  };
  return { ws, request, call: (name, args = {}) => request('tools/call', { name, arguments: args }) };
}

const lockOf = (where, port) => JSON.parse(fs.readFileSync(path.join(where.ideDir, `${port}.lock`), 'utf8'));
const text = (reply) => reply.result.content.map((c) => c.text).join(' ');
const later = (promise, ms = 150) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms, 'no answer'))]);

test('while Axiboard is away, closing all the diff tabs closes every diff that waits', async () => {
  const where = place();
  await startBridge(where);
  const app = appClient(where);
  const port = await app.open('k', [], 0);
  const claude = await cli(port, lockOf(where, port).authToken);
  app.disconnect();
  await waitUntil(() => false, { timeout: 50, interval: 10 });
  const first = claude.call('openDiff', { tab_name: 'A' });
  const second = claude.call('openDiff', { tab_name: 'B' });
  assert.equal(await later(first), 'no answer');
  assert.equal(text(await claude.call('closeAllDiffTabs')), 'ok');
  assert.equal(text(await first), 'TAB_CLOSED');
  assert.equal(text(await second), 'TAB_CLOSED');
});

test('a CLI message that is not JSON is ignored, and the connection goes on', async () => {
  const where = place();
  await startBridge(where);
  const app = appClient(where);
  const port = await app.open('k', [], 0);
  const claude = await cli(port, lockOf(where, port).authToken);
  claude.ws.send('this is not JSON');
  const tools = await claude.request('tools/list', {});
  assert.deepEqual(
    tools.result.tools.map((t) => t.name),
    MCP_TOOLS.map((t) => t.name),
  );
  app.disconnect();
});

test('a socket file a crashed bridge left is replaced, and the bridge starts', async () => {
  const where = place();
  fs.mkdirSync(where.dataDir, { recursive: true });
  const address = controlAddress(where.dataDir);
  const crashed = spawnSync(process.execPath, ['-e', `require('net').createServer().listen(${JSON.stringify(address)}, () => process.kill(process.pid, 'SIGKILL'))`]);
  assert.equal(crashed.signal, 'SIGKILL');
  assert.equal(fs.existsSync(address), true, 'the dead bridge left its socket file');
  const bridge = await startBridge(where);
  assert.equal(bridge.started, true);
  assert.equal(fs.statSync(address).mode & 0o777, 0o600);
  const app = appClient(where);
  assert.equal(await app.start(), true);
  app.disconnect();
});

test('a bridge whose Axiboard has been away too long, with no CLI connected, ends and says why', async () => {
  const where = place();
  const lines = [];
  const bridge = await startBridge(where, { awayMs: 30, log: { info: (m) => lines.push(m), error() {} } });
  const app = appClient(where);
  await app.open('k', [], 0);
  app.disconnect();
  await waitUntil(() => bridge.state.exited, { timeout: 5000, interval: 10 });
  assert.equal(bridge.state.exited, true);
  assert.ok(lines.includes('Axiboard has been away too long and no session is connected'));
});

test('a saved server whose port is taken is dropped, with its lock file, and the others come back', async () => {
  const where = place();
  fs.mkdirSync(where.dataDir, { recursive: true });
  fs.mkdirSync(where.ideDir, { recursive: true });
  const blocker = net.createServer();
  blockers.add(blocker);
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const taken = blocker.address().port;
  const spare = await lowPort();
  fs.writeFileSync(
    bridgeFiles(where.dataDir).state,
    JSON.stringify([
      { key: 'busy', port: taken, token: 'one', folders: [] },
      { key: 'fine', port: spare, token: 'two', folders: ['/f'] },
      { key: 'broken', port: 'x' },
    ]),
  );
  fs.writeFileSync(path.join(where.ideDir, `${taken}.lock`), JSON.stringify({ authToken: 'one' }));
  const errors = [];
  const bridge = await startBridge(where, { log: { info() {}, error: (m) => errors.push(m) } });
  assert.equal(bridge.started, true);
  assert.deepEqual(errors, [`could not open port ${taken} again`]);
  assert.equal(fs.existsSync(path.join(where.ideDir, `${taken}.lock`)), false);
  assert.equal(lockOf(where, spare).authToken, 'two');
  assert.deepEqual(
    JSON.parse(fs.readFileSync(bridgeFiles(where.dataDir).state, 'utf8')).map((s) => s.key),
    ['fine'],
  );
});

test('a bridge that cannot write its info file removes its temporary file and says so', async () => {
  const where = place();
  fs.mkdirSync(bridgeFiles(where.dataDir).info, { recursive: true });
  fs.writeFileSync(path.join(bridgeFiles(where.dataDir).info, 'inside'), 'x');
  const bridge = createIdeBridge({ ...where, version: '1.0.0', log: silent, exit() {} });
  bridges.add(bridge);
  await assert.rejects(bridge.start());
  assert.deepEqual(
    fs.readdirSync(where.dataDir).filter((f) => f.endsWith('.tmp')),
    [],
  );
  await bridge.shutdown(false);
});

test('the protocol: lines are cut at the newline, an empty one is skipped, and a message is one line', () => {
  const got = [];
  const errors = [];
  const read = lineReader(
    (m) => got.push(m),
    (r) => errors.push(r),
  );
  read('{"a":1}\n\n   \n{"b"');
  read(Buffer.from(':2}\n'));
  assert.deepEqual(got, [{ a: 1 }, { b: 2 }]);
  assert.deepEqual(errors, []);
  assert.equal(line({ t: 'close', key: 'k' }), '{"t":"close","key":"k"}\n');
  assert.equal(BRIDGE_PROTOCOL, 1);
  assert.equal(PORT_SPAN, 200);
});

test('the protocol: a line that is not JSON ends the reading, and a line over the limit is dropped', () => {
  const got = [];
  const errors = [];
  const read = lineReader(
    (m) => got.push(m),
    (r) => errors.push(r),
  );
  read('{"a":1}\nnot json\n{"b":2}\n');
  assert.deepEqual(got, [{ a: 1 }]);
  assert.deepEqual(errors, ['not JSON']);

  const limited = [];
  const small = lineReader(
    (m) => limited.push(m),
    (r) => errors.push(r),
    10,
  );
  small('0123456789ab');
  assert.deepEqual(errors, ['not JSON', 'line too long']);
  small('{"c":3}\n');
  assert.deepEqual(limited, [{ c: 3 }], 'the buffer was emptied: the next line is read on its own');
  assert.ok(MAX_LINE > 1024 * 1024);
});

test('the control address is a named pipe on Windows, and moves to the temporary folder when the data folder path is long', () => {
  assert.match(controlAddress('/data', 'win32'), /^\\\\\.\\pipe\\axiboard-ide-bridge-[0-9a-f]{12}$/);
  assert.equal(controlAddress('/data', 'linux', '/tmp'), '/data/ide-bridge.sock');
  const long = `/${'d'.repeat(120)}`;
  assert.match(controlAddress(long, 'linux', '/tmp'), /^\/tmp\/axiboard-ide-[0-9a-f]{12}\.sock$/);
  const longTmp = `/${'t'.repeat(120)}`;
  assert.match(controlAddress(long, 'linux', longTmp), /^\/tmp\/axiboard-ide-[0-9a-f]{12}\.sock$/);
});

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
  return { socket, messages, send: (message) => socket.write(line(message)), until: (check) => waitUntil(check, { timeout: 5000, interval: 5 }) };
}

test('a message from Axiboard that is not one of the known kinds is ignored; the folders of a server are only strings, and a reply for a call that is gone is dropped', async () => {
  const where = place();
  await startBridge(where);
  const app = await rawApp(where);
  app.send({ t: 'weird' });
  app.send({ t: 'reply', key: 'nobody', callId: 1, result: {} });
  app.send({ t: 'open', rid: 1, key: 'k', folders: ['/a', 3, null], basePort: 0 });
  await app.until(() => app.messages.some((m) => m.t === 'opened'));
  const { port } = app.messages.find((m) => m.t === 'opened');
  assert.deepEqual(lockOf(where, port).workspaceFolders, ['/a']);
  app.send({ t: 'open', rid: 2, key: 'other', folders: 'not a list', basePort: 0 });
  await app.until(() => app.messages.filter((m) => m.t === 'opened').length === 2);
  const other = app.messages.filter((m) => m.t === 'opened')[1].port;
  assert.deepEqual(lockOf(where, other).workspaceFolders, []);
  app.send({ t: 'reply', key: 'k', callId: 12345, result: {} });
  app.send({ t: 'open', rid: 3, key: 'k', folders: [], basePort: 0 });
  await app.until(() => app.messages.filter((m) => m.t === 'opened').length === 3);
  assert.equal(app.messages.at(-1).port, port, 'the same key keeps its server');
});

test('an error answer from Axiboard goes to the CLI as a JSON-RPC error, and a CLI that leaves takes its waiting calls with it', async () => {
  const where = place();
  await startBridge(where);
  const app = await rawApp(where);
  app.send({ t: 'open', rid: 1, key: 'k', folders: [], basePort: 0 });
  await app.until(() => app.messages.some((m) => m.t === 'opened'));
  const { port } = app.messages.find((m) => m.t === 'opened');
  const claude = await cli(port, lockOf(where, port).authToken);
  const failing = claude.call('openFile', { filePath: '/x' });
  await app.until(() => app.messages.some((m) => m.t === 'call' && m.name === 'openFile'));
  const call = app.messages.find((m) => m.t === 'call' && m.name === 'openFile');
  app.send({ t: 'reply', key: 'k', callId: call.callId, error: { code: -32000, message: 'no such file' } });
  assert.deepEqual((await failing).error, { code: -32000, message: 'no such file' });
  claude.call('openDiff', { tab_name: 'gone' });
  await app.until(() => app.messages.some((m) => m.t === 'call' && m.name === 'openDiff'));
  claude.ws.close();
  await waitUntil(() => app.messages.some((m) => m.t === 'cli' && m.connected === false), { timeout: 5000, interval: 5 });
  const diff = app.messages.find((m) => m.t === 'call' && m.name === 'openDiff');
  app.send({ t: 'reply', key: 'k', callId: diff.callId, result: {} });
});

test('a CLI that speaks without the subprotocol is let in, a call with no arguments is a call with none, and a notification is not answered', async () => {
  const where = place();
  await startBridge(where);
  const app = appClient(where);
  const port = await app.open('k', [], 0);
  app.disconnect();
  await waitUntil(() => false, { timeout: 100, interval: 10 });
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { headers: { 'x-claude-code-ide-authorization': lockOf(where, port).authToken } });
  sockets.add(ws);
  const replies = [];
  ws.on('message', (data) => replies.push(JSON.parse(data.toString())));
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  assert.equal(ws.protocol, '');
  ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  ws.send(JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'getDiagnostics' } }));
  ws.send(JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'tools/call' }));
  await waitUntil(() => replies.length >= 2, { timeout: 5000, interval: 5 });
  assert.deepEqual(replies.map((r) => r.id).sort(), [7, 8]);
  assert.equal(replies.find((r) => r.id === 8).error.code, -32602);
  const other = new WebSocket(`ws://127.0.0.1:${port}`, 'something-else', { headers: { 'x-claude-code-ide-authorization': lockOf(where, port).authToken } });
  sockets.add(other);
  const outcome = await new Promise((resolve) => {
    other.once('open', () => resolve(`open:${other.protocol}`));
    other.once('error', () => resolve('refused'));
  });
  assert.ok(['refused', 'open:'].includes(outcome), outcome);
});

test('a saved state that is not a list opens nothing, and a lock file that is gone does not stop a server from closing', async () => {
  const where = place();
  fs.mkdirSync(where.dataDir, { recursive: true });
  fs.writeFileSync(bridgeFiles(where.dataDir).state, '{"not":"a list"}');
  const bridge = await startBridge(where);
  assert.deepEqual(
    bridge.servers().map((server) => server.key),
    [],
    'nothing was opened from the state',
  );
  const app = appClient(where);
  const port = await app.open('k', [], 0);
  fs.rmSync(path.join(where.ideDir, `${port}.lock`));
  app.close('k');
  const empty = () => JSON.parse(fs.readFileSync(bridgeFiles(where.dataDir).state, 'utf8')).length === 0;
  assert.equal(await waitUntil(() => !fs.existsSync(bridgeFiles(where.dataDir).state) || empty(), { timeout: 5000, interval: 5 }), true);
  app.disconnect();
});

test('a server that cannot write its lock file is closed again, and Axiboard is told why', { skip: process.getuid?.() === 0 && 'root can write anywhere' }, async () => {
  const where = place();
  fs.mkdirSync(path.dirname(where.ideDir), { recursive: true });
  fs.writeFileSync(where.ideDir, 'a file where the folder should be');
  await startBridge(where);
  const app = await rawApp(where);
  app.send({ t: 'open', rid: 1, key: 'k', folders: [], basePort: 0 });
  await app.until(() => app.messages.some((m) => m.t === 'failed'));
  assert.equal(app.messages.find((m) => m.t === 'failed').rid, 1);
});

test('a server socket that fails for another reason than a taken port is not tried past, and one that cannot close does not hide the error', async () => {
  const where = place();
  await startBridge(where);
  const app = await rawApp(where);
  const real = ws.WebSocketServer;
  let made = 0;
  exportServerClass(
    class extends EventEmitter {
      constructor() {
        super();
        made += 1;
        setImmediate(() => this.emit('error', Object.assign(new Error('too many open files'), { code: 'EMFILE' })));
      }

      close() {
        throw new Error('cannot close');
      }
    },
  );
  try {
    app.send({ t: 'open', rid: 1, key: 'k', folders: [], basePort: 40000 });
    await app.until(() => app.messages.some((m) => m.t === 'failed'));
  } finally {
    exportServerClass(real);
  }
  assert.deepEqual(
    app.messages.find((m) => m.t === 'failed'),
    { t: 'failed', rid: 1, error: 'too many open files' },
  );
  assert.equal(made, 1, 'the next port is not tried');
});

test('a control socket that cannot be made for another reason than being taken is an error of start', { skip: process.getuid?.() === 0 && 'root can write anywhere' }, async () => {
  const where = place();
  fs.mkdirSync(where.dataDir, { recursive: true });
  fs.chmodSync(where.dataDir, 0o500);
  try {
    const bridge = createIdeBridge({ ...where, version: '1.0.0', log: silent, exit() {} });
    bridges.add(bridge);
    await assert.rejects(bridge.start(), (error) => error.code === 'EACCES');
  } finally {
    fs.chmodSync(where.dataDir, 0o700);
  }
});

test('a free port that is refused once is asked for again, and the session gets its server', async () => {
  const where = place();
  await startBridge(where);
  const app = await rawApp(where);
  const real = ws.WebSocketServer;
  let made = 0;
  exportServerClass(function refusedOnce(options) {
    made += 1;
    if (made > 1) return new real(options);
    const refused = Object.assign(new EventEmitter(), { close() {} });
    setImmediate(() => refused.emit('error', Object.assign(new Error('address already in use'), { code: 'EADDRINUSE' })));
    return refused;
  });
  try {
    app.send({ t: 'open', rid: 1, key: 'k', folders: [], basePort: 0 });
    await app.until(() => app.messages.some((m) => m.t === 'opened' || m.t === 'failed'));
  } finally {
    exportServerClass(real);
  }
  assert.equal(app.messages.find((m) => m.t === 'opened').rid, 1);
  assert.equal(made, 2);
});
