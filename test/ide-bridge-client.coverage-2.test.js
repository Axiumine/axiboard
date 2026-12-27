// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ide-bridge-client.ts when the app quits while it connects, when a bridge hangs up as it answers, and when the info
// file of a new bridge is gone as the client reads it; and the timeouts it takes by default.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { waitUntil } = require('../testing/wait-until');

const { createIdeBridgeClient } = require(srcPaths.file('ide-bridge-client'));
const { controlAddress, bridgeFiles, lineReader, line, BRIDGE_PROTOCOL } = require(srcPaths.file('ide-bridge-protocol'));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-client-cov2-'));
const closers = new Set();
after(async () => {
  for (const close of closers) await close();
  fs.rmSync(root, { recursive: true, force: true });
});

let n = 0;
const dataDirOf = () => path.join(root, `d${++n}`);
const welcome = (version = '1.0.0') => line({ t: 'welcome', protocol: BRIDGE_PROTOCOL, version, pid: 4242, servers: [] });

/** A bridge played by the test; `onHello(socket)` answers the hello (the welcome when it is not given). */
async function playBridge(dataDir, { version = '1.0.0', onHello = null } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const files = bridgeFiles(dataDir);
  const clients = new Set();
  const hellos = [];
  const server = net.createServer((socket) => {
    clients.add(socket);
    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => {});
    let said = false;
    socket.on(
      'data',
      lineReader(
        (message) => {
          if (said) return;
          said = true;
          hellos.push(message);
          if (onHello) onHello(socket);
          else socket.write(welcome(version));
        },
        () => socket.destroy(),
      ),
    );
  });
  await new Promise((resolve) => server.listen(controlAddress(dataDir), resolve));
  fs.writeFileSync(files.info, JSON.stringify({ pid: 4242, protocol: BRIDGE_PROTOCOL, version, secret: 'the-secret' }));
  let closed = false;
  const stop = async () => {
    if (closed) return;
    closed = true;
    for (const s of clients) s.destroy();
    await new Promise((resolve) => server.close(resolve));
  };
  closers.add(stop);
  return {
    clients,
    hellos,
    stop,
    drop: () => {
      for (const s of clients) s.destroy();
    },
    stopLater: (ms) =>
      setTimeout(() => {
        void stop();
      }, ms),
  };
}

function makeClient(dataDir, over = {}) {
  const log = { infos: [], errors: [] };
  const client = createIdeBridgeClient({
    dataDir,
    version: '1.0.0',
    spawnBridge: () => {},
    onCall: () => {},
    log: { info: (m) => log.infos.push(m), error: (m) => log.errors.push(m) },
    ...over,
  });
  closers.add(async () => client.disconnect());
  return { client, log };
}

test('a client with no timeouts of its own uses the usual ones, and starts when a bridge runs or left files', async () => {
  const dataDir = dataDirOf();
  const idle = makeClient(dataDir);
  assert.equal(await idle.client.startIfNeeded(), false, 'no bridge and no files: nothing is started');
  idle.client.disconnect();
  const bridge = await playBridge(dataDir);
  const { client } = makeClient(dataDir);
  assert.equal(await client.startIfNeeded(), true);
  assert.equal(client.isConnected(), true);
  assert.equal(client.mayHaveServers(), true);
  assert.equal(bridge.hellos.length, 1);
  client.disconnect();
});

test('a client let go of while it connects does not keep the connection', async () => {
  const dataDir = dataDirOf();
  const bridge = await playBridge(dataDir);
  const { client } = makeClient(dataDir);
  const starting = client.start();
  client.disconnect();
  assert.equal(await starting, false);
  assert.equal(client.isConnected(), false);
  await waitUntil(() => bridge.clients.size === 0, { interval: 10 });
  assert.equal(bridge.hellos.length, 0, 'no hello was sent to a bridge nobody wants to talk to');
});

test('a client let go of while the bridge answers its hello takes the welcome, and a bridge that goes away later is not chased', async () => {
  const dataDir = dataDirOf();
  let late = null;
  const bridge = await playBridge(dataDir, {
    onHello: (socket) => {
      late = () => socket.write(welcome());
    },
  });
  const { client, log } = makeClient(dataDir);
  const starting = client.start();
  await waitUntil(() => late !== null, { interval: 10 });
  client.disconnect();
  late();
  assert.equal(await starting, true);
  bridge.drop();
  await waitUntil(() => bridge.clients.size === 0, { interval: 10 });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(log.errors.includes('[ide-bridge] the bridge went away; starting it again'), false);
});

/** A bridge of another version, which answers the hello with its welcome and rubbish in one write, and stops listening soon. */
async function hangingUpBridge(dataDir) {
  const old = await playBridge(dataDir, {
    version: '0.9.0',
    onHello: (socket) => {
      socket.write(`${welcome('0.9.0')}not a message\n`);
      old.stopLater(40);
    },
  });
  return old;
}

test('a bridge of another version that hangs up as it answers is replaced all the same', async () => {
  const dataDir = dataDirOf();
  await hangingUpBridge(dataDir);
  const { client, log } = makeClient(dataDir, {
    startTimeoutMs: 2000,
    spawnBridge: () => {
      void playBridge(dataDir);
    },
  });
  assert.equal(await client.start(), true);
  assert.ok(log.infos.some((m) => m.startsWith('[ide-bridge] connected to the new bridge')));
  client.disconnect();
});

test('a client let go of while it waits for the new bridge does not connect to it', async () => {
  const dataDir = dataDirOf();
  await hangingUpBridge(dataDir);
  let fresh = null;
  const { client, log } = makeClient(dataDir, {
    startTimeoutMs: 2000,
    spawnBridge: () => {
      client.disconnect();
      void playBridge(dataDir).then((bridge) => {
        fresh = bridge;
      });
    },
  });
  assert.equal(await client.start(), false);
  assert.ok(fresh, 'the new bridge was started');
  assert.equal(client.isConnected(), false);
  assert.equal(
    log.infos.some((m) => m.startsWith('[ide-bridge] connected')),
    false,
  );
});

test('a new bridge whose info file is gone by the time it is read is a failed attempt', async (t) => {
  const dataDir = dataDirOf();
  await hangingUpBridge(dataDir);
  const info = bridgeFiles(dataDir).info;
  let armed = false;
  const connect = net.connect;
  t.mock.method(net, 'connect', (...args) => {
    const socket = connect(...args);
    if (armed)
      socket.once('connect', () => {
        armed = false;
        fs.rmSync(info, { force: true });
      });
    return socket;
  });
  const { client } = makeClient(dataDir, {
    startTimeoutMs: 2000,
    spawnBridge: () => {
      armed = true;
      void playBridge(dataDir);
    },
  });
  assert.equal(await client.start(), false);
  assert.equal(client.isConnected(), false);
  client.disconnect();
});
