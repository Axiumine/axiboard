// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/mcp-bridge.ts against a bridge that is only a socket in this test: the messages a newer bridge could send
// (a tool this version does not know), a CLI that goes, and a server let go of twice.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { waitUntil } = require('../testing/wait-until');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-bridge-fake-'));
process.env.HOME = home;
const dataDir = path.join(home, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const bridge = require(srcPaths.file('mcp-bridge'));
const { BRIDGE_PROTOCOL, bridgeFiles, controlAddress, line, lineReader } = require(srcPaths.file('ide-bridge-protocol'));

const debug = [];
const log = { info() {}, warn() {}, error() {}, debug: (message) => debug.push(message) };
const setup = { dataDir, version: 'test', spawnBridge() {}, log, basePort: () => 0 };

/** The bridge: it welcomes the app, tells what it receives, and sends what the test says. */
function fakeBridge() {
  const received = [];
  let app = null;
  fs.writeFileSync(bridgeFiles(dataDir).info, JSON.stringify({ pid: process.pid, protocol: BRIDGE_PROTOCOL, version: 'test', secret: 's3cret' }));
  const server = net.createServer((socket) => {
    app = socket;
    socket.on('error', () => {});
    socket.on(
      'data',
      lineReader(
        (message) => {
          received.push(message);
          if (message.t === 'hello') socket.write(line({ t: 'welcome', protocol: BRIDGE_PROTOCOL, version: 'test', pid: process.pid, servers: [] }));
          if (message.t === 'open') socket.write(line({ t: 'opened', rid: message.rid, key: message.key, port: 4711 }));
        },
        () => socket.destroy(),
      ),
    );
  });
  server.listen(controlAddress(dataDir));
  return {
    received,
    send: (message) => app.write(line(message)),
    close: () => {
      app?.destroy();
      server.close();
    },
  };
}

const fake = fakeBridge();
after(async () => {
  bridge.shutdownAll();
  fake.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('a tool the bridge passes that this version does not know is answered with an error', async () => {
  await bridge.initIdeBridge(setup);
  const server = await bridge.startMcpServer('s-new', [home], log);
  assert.deepEqual(server.port, 4711);
  fake.send({ t: 'call', key: server.key, callId: 9, name: 'newTool', args: {} });
  await waitUntil(() => fake.received.some((message) => message.t === 'reply'));
  assert.deepEqual(
    fake.received.find((message) => message.t === 'reply'),
    {
      t: 'reply',
      key: server.key,
      callId: 9,
      error: { code: -32602, message: 'Unknown tool: newTool' },
    },
  );
});

test('a CLI that connects and goes is told in the log, also for a server that is not here', async () => {
  const server = await bridge.startMcpServer('s-cli', [home], log);
  fake.send({ t: 'cli', key: server.key, connected: true });
  fake.send({ t: 'cli', key: server.key, connected: false });
  fake.send({ t: 'cli', key: 'no-such-key', connected: true });
  await waitUntil(() => debug.length >= 2);
  assert.deepEqual(debug, ['[mcp] session=s-cli CLI connected', '[mcp] session=s-cli CLI disconnected']);
});

test('a server let go of twice changes nothing', async () => {
  const server = await bridge.startMcpServer('s-twice', [home], log);
  bridge.detachMcpServer(server);
  bridge.detachMcpServer(server);
  bridge.closeMcpServer(server);
  assert.deepEqual(bridge.listPendingDiffs(), []);
});

test('a keep callback that closes a server of the list does not close it twice', async () => {
  const first = await bridge.startMcpServer('s-first', [home], log);
  const second = await bridge.startMcpServer('s-second', [home], log);
  bridge.shutdownAll({
    keep: (sessionId) => {
      if (sessionId === 's-first') bridge.closeMcpServer(second);
      return true;
    },
  });
  await waitUntil(() => fake.received.some((message) => message.t === 'close'));
  assert.deepEqual(
    fake.received.filter((message) => message.t === 'close'),
    [{ t: 'close', key: second.key }],
  );
  assert.notEqual(first.key, second.key);
  await bridge.initIdeBridge(setup);
});

test('a hundred calls wait for a session that is not picked up yet, and no more', async () => {
  const live = await bridge.startMcpServer('s-live', [home], log);
  debug.length = 0;
  for (let i = 0; i < 105; i++) fake.send({ t: 'call', key: 'later', callId: 1000 + i, name: 'getDiagnostics', args: {} });
  fake.send({ t: 'cli', key: live.key, connected: true });
  await waitUntil(() => debug.length === 1);
  fake.received.length = 0;
  bridge.adoptMcpServer('s-later', 'later', 4712);
  fake.send({ t: 'call', key: 'later', callId: 2000, name: 'getDiagnostics', args: {} });
  await waitUntil(() => fake.received.some((message) => message.t === 'reply' && message.callId === 2000));
  const answered = fake.received.filter((message) => message.t === 'reply' && message.key === 'later');
  assert.equal(answered.length, 101);
  assert.ok(answered.every((message) => message.result.content[0].text === '[]'));
  bridge.resetForTests();
  bridge.resetForTests();
});
