// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's side of the IDE bridge (ide-bridge-client.ts) against a bridge this test plays: one that goes away,
// one that never answers, one of another version that takes a moment to stop, a bridge that cannot be started, and
// messages the client does not know.
const srcPaths = require('../testing/paths');
const { test, mock, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { waitUntil } = require('../testing/wait-until');

const { createIdeBridgeClient } = require(srcPaths.file('ide-bridge-client'));
const { controlAddress, bridgeFiles, lineReader, line, BRIDGE_PROTOCOL } = require(srcPaths.file('ide-bridge-protocol'));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-client-'));
const closers = new Set();
after(async () => {
  for (const close of closers) await close();
  fs.rmSync(root, { recursive: true, force: true });
});

let n = 0;
const dataDirOf = () => path.join(root, `d${++n}`);

/**
 * A bridge played by the test: it listens on the data folder's control address, writes the info file and welcomes
 * whoever says hello with the right secret. `received` holds the messages after the hello; `onMessage` answers them.
 */
async function playBridge(dataDir, { version = '1.0.0', protocol = BRIDGE_PROTOCOL, onMessage = () => {}, onHello = null, lingerMs = 0, secret = 'the-secret' } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const files = bridgeFiles(dataDir);
  const received = [];
  const clients = new Set();
  const server = net.createServer((socket) => {
    clients.add(socket);
    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => {});
    let hello = false;
    socket.on(
      'data',
      lineReader(
        (message) => {
          if (!hello) {
            hello = true;
            if (onHello) onHello(socket, message);
            else socket.write(line({ t: 'welcome', protocol, version, pid: 4242, servers: [] }));
            return;
          }
          received.push(message);
          onMessage(message, socket);
          if (message.t === 'shutdown' && lingerMs) setTimeout(() => socket.destroy(), 0);
        },
        () => socket.destroy(),
      ),
    );
  });
  await new Promise((resolve) => server.listen(controlAddress(dataDir), resolve));
  fs.writeFileSync(files.info, JSON.stringify({ pid: 4242, protocol, version, secret }));
  let closed = false;
  const stop = async () => {
    if (closed) return;
    closed = true;
    for (const s of clients) s.destroy();
    await new Promise((resolve) => server.close(resolve));
  };
  closers.add(stop);
  return {
    received,
    clients,
    stop,
    server,
    drop: () => {
      for (const s of clients) s.destroy();
    },
    /** Stop listening after a while, but go on accepting until then (an old bridge that is handing over). */
    stopLater: (ms) =>
      setTimeout(() => {
        void stop();
      }, ms),
  };
}

function makeClient(dataDir, over = {}) {
  const log = { infos: [], errors: [] };
  const calls = [];
  const clis = [];
  const welcomes = [];
  const client = createIdeBridgeClient({
    dataDir,
    version: '1.0.0',
    spawnBridge: () => {},
    startTimeoutMs: 300,
    openTimeoutMs: 40,
    log: { info: (m) => log.infos.push(m), error: (m) => log.errors.push(m) },
    onCall: (...args) => calls.push(args),
    onCli: (key, connected) => clis.push([key, connected]),
    onWelcome: (servers) => welcomes.push(servers),
    ...over,
  });
  closers.add(async () => client.disconnect());
  return { client, log, calls, clis, welcomes };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Polls on setImmediate, which mock timers leave alone (waitUntil sleeps with setTimeout). */
async function settle(check, timeout = 3000) {
  const deadline = Date.now() + timeout;
  while (!check() && Date.now() < deadline) await tick();
  return check();
}

test('a bridge of another version that takes a moment to stop listening is waited for, then replaced', async () => {
  const dataDir = dataDirOf();
  const old = await playBridge(dataDir, {
    version: '0.9.0',
    lingerMs: 1,
    onMessage: (m) => {
      if (m.t === 'shutdown') old.stopLater(120);
    },
  });
  let next = null;
  const { client, log, welcomes } = makeClient(dataDir, {
    startTimeoutMs: 2000,
    spawnBridge: () => {
      void playBridge(dataDir).then((b) => {
        next = b;
      });
    },
  });
  assert.equal(await client.start(), true);
  assert.deepEqual(old.received, [{ t: 'shutdown', handover: true }]);
  assert.ok(next, 'the new bridge was started once the old one was gone');
  assert.ok(log.infos.some((m) => m.startsWith('[ide-bridge] replacing the bridge of 0.9.0 (protocol 1)')));
  assert.ok(log.infos.some((m) => m.startsWith('[ide-bridge] connected to the new bridge (pid 4242')));
  assert.equal(welcomes.length, 1);
  assert.equal(client.isConnected(), true);
});

test('the replacement bridge that never writes its info file leaves the client unconnected', async () => {
  const dataDir = dataDirOf();
  const old = await playBridge(dataDir, {
    version: '0.9.0',
    lingerMs: 1,
    onMessage: (m) => {
      if (m.t === 'shutdown') old.stopLater(10);
    },
  });
  const { client } = makeClient(dataDir, { startTimeoutMs: 150, spawnBridge: () => {} });
  assert.equal(await client.start(), false);
  assert.equal(client.isConnected(), false);
  client.disconnect();
});

test('a replacement that does not answer the hello is a failed attempt; an info file without a secret is no bridge', async () => {
  const dataDir = dataDirOf();
  const old = await playBridge(dataDir, {
    version: '0.9.0',
    lingerMs: 1,
    onMessage: (m) => {
      if (m.t === 'shutdown') old.stopLater(10);
    },
  });
  const mute = { current: null };
  const { client } = makeClient(dataDir, {
    startTimeoutMs: 1000,
    spawnBridge: () => {
      void playBridge(dataDir, {
        onHello: (socket) => {
          mute.current = socket;
          socket.destroy();
        },
      });
    },
  });
  assert.equal(await client.start(), false);
  assert.ok(mute.current, 'the new bridge was reached and hung up');
  client.disconnect();
  const bare = dataDirOf();
  const bridge = await playBridge(bare);
  fs.writeFileSync(bridgeFiles(bare).info, JSON.stringify({ pid: 1, protocol: 1, version: '1.0.0' }));
  const second = makeClient(bare);
  assert.equal(await second.client.start(), false);
  assert.deepEqual(bridge.received, []);
  second.client.disconnect();
});

test('when the bridge goes away, the open that waits is rejected, and the client reconnects by itself', async () => {
  const dataDir = dataDirOf();
  const bridge = await playBridge(dataDir, {
    onMessage: (m, socket) => {
      if (m.t === 'open') socket.destroy();
    },
  });
  const { client, log } = makeClient(dataDir, { openTimeoutMs: 5000 });
  assert.equal(await client.start(), true);
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await assert.rejects(client.open('k', [], 0), /The IDE bridge went away/);
    assert.ok(log.errors.includes('[ide-bridge] the bridge went away; starting it again'));
    assert.equal(client.isConnected(), false);
    mock.timers.tick(500);
    await settle(() => client.isConnected(), 3000);
    assert.equal(client.isConnected(), true);
    assert.ok(bridge.clients.size >= 1);
  } finally {
    mock.timers.reset();
  }
  client.disconnect();
});

test('a bridge that keeps failing is tried again with growing delays, and given up after six tries', async () => {
  const dataDir = dataDirOf();
  const spawns = [];
  const { client, log } = makeClient(dataDir, { startTimeoutMs: 0, spawnBridge: () => spawns.push(Date.now()) });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    assert.equal(await client.start(), false);
    const delays = [500, 1000, 2000, 4000, 8000, 16000];
    for (const delay of delays) {
      assert.equal(spawns.length, delays.indexOf(delay) + 1);
      mock.timers.tick(delay - 1);
      await tick();
      assert.equal(spawns.length, delays.indexOf(delay) + 1, `not before ${delay} ms`);
      mock.timers.tick(1);
      await settle(() => spawns.length === delays.indexOf(delay) + 2, 2000);
    }
    assert.equal(spawns.length, 7);
    await settle(() => log.errors.includes('[ide-bridge] giving up until a session asks for a server'), 2000);
    mock.timers.tick(60_000);
    await tick();
    assert.equal(spawns.length, 7, 'no timer is left to try again');
  } finally {
    mock.timers.reset();
  }
  client.disconnect();
});

test('a bridge that cannot be spawned is logged, and the attempt fails', async () => {
  const dataDir = dataDirOf();
  const { client, log } = makeClient(dataDir, {
    spawnBridge: () => {
      throw new Error('no executable');
    },
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    assert.equal(await client.start(), false);
    assert.deepEqual(log.errors, ['[ide-bridge] could not connect']);
    assert.equal(client.mayHaveServers(), false);
    assert.equal(await client.startIfNeeded(), false);
  } finally {
    mock.timers.reset();
  }
  client.disconnect();
});

test('a bridge that does not answer an open is reported after the timeout, and its late answer is ignored', async () => {
  const dataDir = dataDirOf();
  let answer = null;
  // nosemgrep: ajinabraham.njsscan.xss.xss_node.express_xss -- a line written to a local socket of a test, not to a web page
  await playBridge(dataDir, {
    onMessage: (m, socket) => {
      // nosemgrep: ajinabraham.njsscan.xss.xss_node.express_xss -- a line written to a local socket of a test, not to a web page
      if (m.t === 'open') answer = () => socket.write(line({ t: 'opened', rid: m.rid, key: m.key, port: 1234 }));
    },
  });
  const { client } = makeClient(dataDir);
  await assert.rejects(client.open('k', ['/f'], 5000), /The IDE bridge did not answer/);
  answer();
  await tick();
  assert.equal(client.isConnected(), true);
  client.disconnect();
});

test('an open on a connection that is let go of in the meantime is rejected as not connected', async () => {
  const dataDir = dataDirOf();
  await playBridge(dataDir);
  const { client } = makeClient(dataDir);
  assert.equal(await client.start(), true);
  const opening = client.open('k', [], 0);
  client.disconnect();
  await assert.rejects(opening, /The IDE bridge is not connected/);
});

test('the bridge opens a server, calls a tool, reports a CLI, and a failed open is an error', async () => {
  const dataDir = dataDirOf();
  const bridge = await playBridge(dataDir, {
    onMessage: (m, socket) => {
      if (m.t !== 'open') return;
      // nosemgrep: ajinabraham.njsscan.xss.xss_node.express_xss -- a line written to a local socket of a test, not to a web page
      if (m.key === 'bad') socket.write(line({ t: 'failed', rid: m.rid, error: 'no port left' }));
      else {
        socket.write(line({ t: 'opened', rid: 999, key: 'other', port: 1 }));
        // nosemgrep: ajinabraham.njsscan.xss.xss_node.express_xss -- a line written to a local socket of a test, not to a web page
        socket.write(line({ t: 'call', key: m.key, callId: 7, name: 'openFile' }));
        // nosemgrep: ajinabraham.njsscan.xss.xss_node.express_xss -- a line written to a local socket of a test, not to a web page
        socket.write(line({ t: 'call', key: m.key, callId: 8, name: 'openDiff', args: { tab_name: 'A' } }));
        // nosemgrep: ajinabraham.njsscan.xss.xss_node.express_xss -- a line written to a local socket of a test, not to a web page
        socket.write(line({ t: 'cli', key: m.key, connected: true }));
        socket.write(line({ t: 'surprise' }));
        // nosemgrep: ajinabraham.njsscan.xss.xss_node.express_xss -- a line written to a local socket of a test, not to a web page
        socket.write(line({ t: 'opened', rid: m.rid, key: m.key, port: 5555 }));
      }
    },
  });
  const { client, calls, clis } = makeClient(dataDir, { openTimeoutMs: 2000 });
  assert.equal(await client.open('k', ['/f'], 5000), 5555);
  assert.deepEqual(bridge.received[0], { t: 'open', rid: 1, key: 'k', folders: ['/f'], basePort: 5000 });
  await waitUntil(() => clis.length === 1, { timeout: 2000, interval: 5 });
  assert.deepEqual(calls, [
    ['k', 7, 'openFile', {}],
    ['k', 8, 'openDiff', { tab_name: 'A' }],
  ]);
  assert.deepEqual(clis, [['k', true]]);
  await assert.rejects(client.open('bad', [], 0), /no port left/);
  client.reply('k', 8, { result: 'ok' });
  client.close('k');
  await waitUntil(() => bridge.received.length >= 4, { timeout: 2000, interval: 5 });
  assert.deepEqual(bridge.received.slice(-2), [
    { t: 'reply', key: 'k', callId: 8, result: 'ok' },
    { t: 'close', key: 'k' },
  ]);
  client.disconnect();
});

test('what a bridge says before its welcome, and rubbish after it, do not break the connection', async () => {
  const dataDir = dataDirOf();
  await playBridge(dataDir, {
    onHello: (socket) => {
      socket.write(line({ t: 'opened', rid: 1, key: 'k', port: 1 }));
      socket.write(line({ t: 'welcome', protocol: BRIDGE_PROTOCOL, version: '1.0.0', pid: 1, servers: [{ key: 'k', port: 1, folders: [], connected: false }] }));
      socket.write(line({ t: 'call', key: 'k', callId: 1, name: 'openDiff', args: {} }));
    },
  });
  const { client, calls, welcomes } = makeClient(dataDir);
  assert.equal(await client.start(), true);
  assert.deepEqual(
    welcomes[0].map((s) => s.key),
    ['k'],
  );
  assert.deepEqual(
    client.servers().map((s) => s.key),
    ['k'],
  );
  assert.deepEqual(calls, [['k', 1, 'openDiff', {}]], 'the call that came with the welcome is passed on after it');
  assert.equal(client.mayHaveServers(), true);
  client.disconnect();
  assert.deepEqual(client.servers(), []);
});

test('a bridge that says something that is not JSON is hung up on, and one that never welcomes is given up on', async () => {
  const dataDir = dataDirOf();
  const rubbish = await playBridge(dataDir, { onHello: (socket) => socket.write('this is not JSON\n') });
  const a = makeClient(dataDir, { startTimeoutMs: 100 });
  assert.equal(await a.client.start(), false);
  await rubbish.stop();
  a.client.disconnect();

  const other = dataDirOf();
  let heard = false;
  await playBridge(other, {
    onHello: (socket) => {
      heard = true;
      socket.write(line({ t: 'surprise' }));
    },
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const b = makeClient(other, { startTimeoutMs: 100 });
    let answer;
    b.client.start().then((given) => (answer = given));
    // The client sets its timer when it says hello, however late a busy computer lets it: then it hears the surprise.
    assert.ok(await settle(() => heard, 15_000), 'the bridge heard a hello');
    await settle(() => false, 30);
    await settle(() => {
      mock.timers.tick(5_000);
      return answer !== undefined;
    }, 15_000);
    assert.equal(answer, false);
    b.client.disconnect();
  } finally {
    mock.timers.reset();
  }
});

test('a client on Windows connects through the named pipe of its data folder', async () => {
  const dataDir = dataDirOf();
  const spawns = [];
  const { client } = makeClient(dataDir, { platform: 'win32', startTimeoutMs: 0, spawnBridge: () => spawns.push(1) });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    assert.equal(await client.start(), false);
    assert.equal(spawns.length, 1);
  } finally {
    mock.timers.reset();
  }
  client.disconnect();
});

test('disconnecting while a retry waits cancels it', async () => {
  const dataDir = dataDirOf();
  const spawns = [];
  const { client } = makeClient(dataDir, { startTimeoutMs: 0, spawnBridge: () => spawns.push(1) });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await client.start();
    client.disconnect();
    mock.timers.tick(60_000);
    await tick();
    assert.equal(spawns.length, 1);
    assert.equal(await client.start(), false, 'a stopped client does not retry');
  } finally {
    mock.timers.reset();
  }
});

test('an open with no bridge to ask is an error, and a second failure while a retry waits does not set a second timer', async () => {
  const dataDir = dataDirOf();
  const spawns = [];
  const { client } = makeClient(dataDir, { startTimeoutMs: 0, spawnBridge: () => spawns.push(1) });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await assert.rejects(client.open('k', [], 0), /The IDE bridge is not running/);
    assert.equal(await client.start(), false);
    assert.equal(spawns.length, 2);
    mock.timers.tick(500);
    await settle(() => spawns.length === 3, 2000);
    assert.equal(spawns.length, 3, 'one retry, not two');
  } finally {
    mock.timers.reset();
  }
  client.disconnect();
});
