// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/mcp-bridge.ts that test/mcp-bridge.test.js leaves out: the bridge before it is set up,
// an unknown tool, the answers of a diff, a diff the bridge passes twice, a file that cannot be read, and a CLI
// of a server this process let go of.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const WebSocket = require('ws');
const { waitUntil } = require('../testing/wait-until');

// The bridge writes its lock files under ~/.claude/ide: keep them out of the real one.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-bridge-cov-'));
process.env.HOME = home;
const ideDir = path.join(home, '.claude', 'ide');
const dataDir = path.join(home, 'data');

const { addSink } = require(srcPaths.file('broadcast'));
const { createIdeBridge } = require(srcPaths.file('ide-bridge-server'));
const { BRIDGE_PROTOCOL, bridgeFiles, controlAddress, line } = require(srcPaths.file('ide-bridge-protocol'));
const bridge = require(srcPaths.file('mcp-bridge'));

const calls = [];
const log = {
  info() {},
  warn() {},
  error() {},
  debug: (message) => calls.push(message),
};
const events = [];
addSink((channel, args) => {
  if (channel.startsWith('mcp-')) events.push([channel, ...args]);
});

const setup = { dataDir, version: 'test', spawnBridge, log, basePort: () => 0 };
let ideBridge = null;
function spawnBridge() {
  ideBridge = createIdeBridge({ dataDir, ideDir, version: 'test', log, exit() {}, checkEveryMs: 60_000 });
  void ideBridge.start();
}

const clients = new Set();

/** A second app that says hello to the bridge: the bridge drops the first, which connects again and takes it back. */
function takeBridge() {
  const { secret } = JSON.parse(fs.readFileSync(bridgeFiles(dataDir).info, 'utf8'));
  const state = { welcomed: false, dropped: false };
  const socket = net.connect(controlAddress(dataDir));
  clients.add(socket);
  socket.on('error', () => {});
  socket.on('data', () => {
    state.welcomed = true;
  });
  socket.on('close', () => {
    state.dropped = true;
  });
  socket.write(line({ t: 'hello', secret, protocol: BRIDGE_PROTOCOL, version: 'test' }));
  return state;
}
after(async () => {
  bridge.shutdownAll();
  for (const ws of clients) (ws.terminate ?? ws.destroy).call(ws);
  await ideBridge?.shutdown(false);
  fs.rmSync(home, { recursive: true, force: true });
});

const tokenOf = (port) => JSON.parse(fs.readFileSync(path.join(ideDir, `${port}.lock`), 'utf8')).authToken;

/** A Claude CLI connected to a session's server; `send` writes one request with the id it is given. */
async function connect(server) {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}`, 'mcp', { headers: { 'x-claude-code-ide-authorization': tokenOf(server.port) } });
  clients.add(ws);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  const replies = new Map();
  ws.on('message', (data) => {
    const message = JSON.parse(data.toString());
    replies.get(message.id)?.(message);
  });
  const send = (id, name, args) => {
    const reply = new Promise((resolve) => replies.set(id, resolve));
    ws.send(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }));
    return reply;
  };
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_insecure_random_generator -- a unique id for a test, not a secret
  return { ws, send, call: (name, args) => send(Math.floor(Math.random() * 1e9), name, args) };
}

const until = async (check) => {
  await waitUntil(check, { interval: 5 });
  assert.ok(check(), 'timed out');
};

test('before the bridge is set up: nothing is ready, no server starts, nothing is left to reconcile', async () => {
  assert.equal(bridge.DEFAULT_IDE_BASE_PORT, 49746);
  assert.equal(await bridge.ideBridgeReady(), false);
  await assert.rejects(bridge.startMcpServer('s-none', [home]), /The IDE bridge is not set up/);
  await bridge.reconcileMcpServers();
  assert.equal(bridge.adoptMcpServer('s-none', null), null);
  assert.equal(bridge.adoptMcpServer('s-none', ''), null);
  assert.deepEqual(bridge.adoptMcpServer('s-a', 'key-a'), { port: 0, key: 'key-a' });
  assert.deepEqual(bridge.adoptMcpServer('s-a', 'key-a', 4242), { port: 0, key: 'key-a' }, 'a known key keeps its entry');
  assert.deepEqual(bridge.adoptMcpServer('s-b', 'key-b', 4242), { port: 4242, key: 'key-b' });
  bridge.rekeyMcpServer('s-unknown', 's-other');
  bridge.closeMcpServer(null);
  bridge.detachMcpServer(null);
  bridge.detachMcpServer({ port: 1, key: 'no-such-key' });
  bridge.shutdownMcpServer('s-unknown');
  bridge.shutdownAll({ keep: (id) => id === 's-a' });
  assert.deepEqual(bridge.listPendingDiffs(), []);
  bridge.resetForTests();
});

test('an unknown tool is answered with an error, a diff answered edited or as it is, a file that is not there is empty', async () => {
  void bridge.initIdeBridge(setup);
  const claude = await connect(await bridge.startMcpServer('s-tools', [home], log));
  assert.equal(await bridge.ideBridgeReady(), true);
  events.length = 0;

  const unknown = await claude.call('noSuchTool', {});
  assert.deepEqual(unknown.error, { code: -32602, message: 'Unknown tool: noSuchTool' });

  const missing = path.join(home, 'missing.txt');
  const opened = await claude.call('openFile', { filePath: missing, preview: true, startText: 'a', endText: 'b' });
  assert.equal(opened.result.content[0].text, 'ok');
  assert.deepEqual(events.at(-1), ['mcp-open-file', 's-tools', { filePath: missing, content: '', preview: true, startText: 'a', endText: 'b' }]);
  assert.ok(calls.some((message) => message.startsWith(`[mcp] Could not read ${missing}:`)));

  const file = path.join(home, 'edit.txt');
  fs.writeFileSync(file, 'old\n');
  const args = { old_file_path: file, new_file_path: file, new_file_contents: 'new\n', tab_name: 'edit' };
  events.length = 0;
  const edited = claude.call('openDiff', args);
  await until(() => events.length === 1);
  assert.equal(bridge.resolvePendingDiff('s-tools', events[0][2], 'accept-edited', 'mine\n'), true);
  assert.deepEqual((await edited).result.content, [
    { type: 'text', text: 'FILE_SAVED' },
    { type: 'text', text: 'mine\n' },
  ]);

  events.length = 0;
  const accepted = claude.call('openDiff', args);
  await until(() => events.length === 1);
  assert.equal(bridge.resolvePendingDiff('s-tools', events[0][2], 'accept', null), true);
  assert.deepEqual((await accepted).result.content, [{ type: 'text', text: 'TAB_CLOSED' }]);

  bridge.shutdownMcpServer('s-tools');
});

test('a diff the bridge passes again while its file is still being read is shown once', async (t) => {
  events.length = 0;
  const file = path.join(home, 'slow.txt');
  fs.writeFileSync(file, 'old\n');
  const claude = await connect(await bridge.startMcpServer('s-slow', [home], log));
  // The file is read on a thread of the pool: here that read waits, as one on a drive that is slow does.
  const { open } = fs.promises;
  const held = [];
  t.mock.method(fs.promises, 'open', (name, ...rest) => (name === file ? new Promise((resolve) => held.push(() => resolve(open(name, ...rest)))) : open(name, ...rest)));
  const args = { old_file_path: file, new_file_path: file, new_file_contents: 'new\n', tab_name: 'slow' };
  const first = claude.call('openDiff', args);
  await until(() => held.length === 1);
  const intruder = takeBridge();
  await until(() => intruder.welcomed);
  await waitUntil(() => intruder.dropped, { interval: 20, timeout: 10_000 });
  assert.equal(await bridge.ideBridgeReady(), true);
  await until(() => held.length === 2);
  for (const release of held) release();
  await until(() => events.length === 1);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(events.filter(([channel]) => channel === 'mcp-open-diff').length, 1);
  assert.equal(bridge.listPendingDiffs().length, 1);
  bridge.resolvePendingDiff('s-slow', events[0][2], 'reject', null);
  assert.deepEqual((await first).result.content, [{ type: 'text', text: 'DIFF_REJECTED' }]);
  bridge.shutdownMcpServer('s-slow');
});

test('a diff whose session ends while its file is read is not shown: nobody could answer it', async (t) => {
  events.length = 0;
  const file = path.join(home, 'ending.txt');
  fs.writeFileSync(file, 'old\n');
  const claude = await connect(await bridge.startMcpServer('s-ending', [home], log));
  const { open } = fs.promises;
  const held = [];
  t.mock.method(fs.promises, 'open', (name, ...rest) => (name === file ? new Promise((resolve) => held.push(() => resolve(open(name, ...rest)))) : open(name, ...rest)));
  void claude.call('openDiff', { old_file_path: file, new_file_path: file, new_file_contents: 'new\n', tab_name: 'ending' });
  await until(() => held.length === 1);
  bridge.shutdownMcpServer('s-ending');
  held[0]();
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(
    events.some(([channel]) => channel === 'mcp-open-diff'),
    false,
  );
  assert.equal(bridge.listPendingDiffs().length, 0);
});

test('a diff the bridge passes twice is shown once; a CLI of a server this process let go of is not an error', async () => {
  events.length = 0;
  const file = path.join(home, 'twice.txt');
  fs.writeFileSync(file, 'old\n');
  const claude = await connect(await bridge.startMcpServer('s-twice', [home], log));
  const args = { old_file_path: file, new_file_path: file, new_file_contents: 'new\n', tab_name: 'twice' };
  const first = claude.call('openDiff', args);
  await until(() => events.length === 1);
  // Another connection takes the bridge from Axiboard, which connects again: the bridge passes the diffs that wait once more.
  const intruder = takeBridge();
  await until(() => intruder.welcomed);
  await waitUntil(() => intruder.dropped, { interval: 20, timeout: 10_000 });
  assert.equal(await bridge.ideBridgeReady(), true);
  await claude.call('getDiagnostics', {});
  assert.equal(events.filter(([channel]) => channel === 'mcp-open-diff').length, 1);
  bridge.resolvePendingDiff('s-twice', events[0][2], 'reject', null);
  assert.deepEqual((await first).result.content, [{ type: 'text', text: 'DIFF_REJECTED' }]);

  const kept = await bridge.startMcpServer('s-kept', [home], log);
  bridge.detachMcpServer(kept);
  const other = await connect(kept);
  const waiting = other.call('getDiagnostics', {});
  assert.deepEqual(bridge.adoptMcpServer('s-kept', kept.key, kept.port), kept, 'the call that waited is answered when its session is picked up');
  assert.equal((await waiting).result.content[0].text, '[]');
  bridge.shutdownMcpServer('s-twice');
});
