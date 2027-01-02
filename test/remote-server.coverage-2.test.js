// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-server.ts that the other tests leave out: the addresses of odd cards and names, a
// listener or a cleanup that fails, sockets that will not close or ping, a handshake that is not text, a device revoked
// while it proves itself, a request that is not one, a path that is not the socket's, a second start, and a port that
// cannot be listened on for another reason than being busy.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const nacl = require('tweetnacl');
const WebSocket = require('ws');

const { createRemoteProtocol } = require(srcPaths.file('shared/src/remote-protocol'));
const { createRemoteAuth } = require(srcPaths.file('remote-auth'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createRemoteServer, reachableAddresses, WS_PATH, CLOSE } = require(srcPaths.file('remote-server'));

const protocol = createRemoteProtocol(nacl);

function build(options = {}) {
  const settings = new Map();
  const auth = createRemoteAuth({
    nacl,
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
  });
  const logged = { warn: [], error: [] };
  const log = { info() {}, warn: (message) => logged.warn.push(message), error: (message) => logged.error.push(message) };
  const api = createRemoteApi({ getHandler: () => null });
  const server = createRemoteServer({ protocol: options.protocol ?? protocol, auth, api, log, appVersion: '9.9.9', desktopName: 'Test Mac', ...options.server });
  return { server, auth, logged };
}

const until = async (condition) => {
  for (const end = performance.now() + 60_000; !condition() && performance.now() < end;) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(condition(), true, 'the condition came true');
};

/** A paired phone, connected: its socket, its sealed channel and the close code once it comes. */
function connectPhone(port, auth) {
  const device = nacl.box.keyPair();
  auth.completePairing(auth.startPairing().code, device.publicKey, 'Phone');
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`);
    const phone = { ws, closeCode: null };
    let pending = null;
    ws.on('open', () => {
      const hello = protocol.phoneHello(device, { mode: 'auth', name: 'Phone' });
      pending = hello.state;
      ws.send(JSON.stringify(hello.message));
    });
    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        const answer = protocol.phoneAnswer(JSON.parse(data.toString()), pending, { device, desktopPublicKey: auth.identity().publicKey, pairingCode: null });
        phone.channel = answer.channel;
        ws.send(JSON.stringify(answer.message));
      } else if (phone.channel.open(data).event === 'remote-access-hello') {
        resolve(phone);
      }
    });
    ws.on('close', (code) => {
      phone.closeCode = code;
    });
  });
}

/** Make the sockets the server holds (not the phone's) fail at `method`. */
function breakServerSockets(t, method) {
  const original = WebSocket.prototype[method];
  t.mock.method(WebSocket.prototype, method, function broken(...args) {
    if (this._isServer) throw new Error(`${method} failed`);
    return original.apply(this, args);
  });
}

// --- the addresses ---

test('the addresses of a computer with no cards, a card with no addresses, a name with or without .local, or none', () => {
  assert.deepEqual(reachableAddresses(null), []);
  const card = [{ address: '192.168.1.5', family: 'IPv4', internal: false }];
  assert.deepEqual(reachableAddresses({ lost: undefined, en0: card }, 'studio.local'), ['192.168.1.5', 'studio.local']);
  assert.deepEqual(reachableAddresses({ en0: card }, 'studio'), ['192.168.1.5', 'studio.local']);
  assert.deepEqual(reachableAddresses({ en0: card }), ['192.168.1.5']);
});

// --- listeners that fail ---

test('a status listener that fails is logged and the server goes on, and a cleanup that fails is logged on a disconnect and on stop', async () => {
  let fail = true;
  const { server, auth, logged } = build({
    server: {
      onStatus: () => {
        if (fail) throw new Error('listener');
      },
      onClientClosed: () => {
        throw new Error('cleanup');
      },
    },
  });
  const { port } = await server.start(0);
  assert.match(logged.error[0], /status listener failed/);
  fail = false;
  const phone = await connectPhone(port, auth);
  phone.ws.close();
  await until(() => logged.error.some((line) => /cleanup after a disconnect failed/.test(line)));
  const second = await connectPhone(port, auth);
  await server.stop();
  await until(() => second.closeCode !== null);
  assert.ok(logged.error.some((line) => /cleanup on stop failed/.test(line)));
});

test('a server that is started twice is the same server, and a phone handle that sends after its phone left sends nothing', async (t) => {
  const handles = [];
  const { server, auth } = build({ server: { onClientClosed: (handle) => handles.push(handle) } });
  const first = await server.start(0);
  t.after(() => server.stop());
  assert.deepEqual(await server.start(0), first);
  const phone = await connectPhone(first.port, auth);
  phone.ws.close();
  await until(() => handles.length === 1);
  assert.doesNotThrow(() => handles[0].send({ event: 'late', args: [] }));
});

// --- sockets that will not close, ping or end ---

test('a socket that will not close does not stop a revoke, a failed handshake, or turning the server off', async (t) => {
  breakServerSockets(t, 'close');
  breakServerSockets(t, 'terminate');
  const { server, auth, logged } = build();
  const { port } = await server.start(0);
  const phone = await connectPhone(port, auth);
  server.disconnectDevice(auth.listDevices()[0].id);
  const raw = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`);
  raw.on('error', () => {});
  await new Promise((resolve) => raw.once('open', resolve));
  raw.send(Buffer.from([1, 2, 3]));
  await until(() => logged.warn.some((line) => /Expected a handshake message/.test(line)));
  // Its sockets cannot be terminated here, so the phones let go for it.
  const stopping = server.stop();
  phone.ws.terminate();
  raw.terminate();
  assert.equal((await stopping).running, false);
});

test('a phone that cannot be pinged is left to the next beat', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  breakServerSockets(t, 'ping');
  const { server, auth } = build();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const phone = await connectPhone(port, auth);
  t.mock.timers.tick(30_000);
  assert.equal(phone.closeCode, null);
});

// --- a phone that does not follow the protocol ---

test('a binary frame where a handshake goes closes the connection', async (t) => {
  const { server } = build();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`);
  const closing = new Promise((resolve) => ws.once('close', (code) => resolve(code)));
  await new Promise((resolve) => ws.once('open', resolve));
  ws.send(Buffer.from([1, 2, 3]));
  assert.equal(await closing, CLOSE.PROTOCOL);
});

test('a device revoked while it proves itself is turned away as unknown', async (t) => {
  const { server, auth } = build();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const device = nacl.box.keyPair();
  auth.completePairing(auth.startPairing().code, device.publicKey, 'Phone');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`);
  const closing = new Promise((resolve) => ws.once('close', (code) => resolve(code)));
  const hello = protocol.phoneHello(device, { mode: 'auth', name: 'Phone' });
  ws.once('open', () => ws.send(JSON.stringify(hello.message)));
  ws.once('message', (data) => {
    auth.revokeDevice(auth.listDevices()[0].id);
    const answer = protocol.phoneAnswer(JSON.parse(data.toString()), hello.state, { device, desktopPublicKey: auth.identity().publicKey, pairingCode: null });
    ws.send(JSON.stringify(answer.message));
  });
  assert.equal(await closing, CLOSE.UNKNOWN_DEVICE);
});

test('a request with no method, or a failure with no message, closes the connection', async (t) => {
  const { server, auth, logged } = build();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const phone = await connectPhone(port, auth);
  phone.ws.send(phone.channel.seal({ id: 1 }));
  await until(() => phone.closeCode !== null);
  assert.equal(phone.closeCode, CLOSE.PROTOCOL);
  assert.ok(logged.warn.some((line) => /Malformed request/.test(line)));

  const broken = build({
    protocol: {
      ...protocol,
      desktopChallenge() {
        throw new Error('');
      },
    },
  });
  const raw = await broken.server.start(0);
  t.after(() => broken.server.stop());
  // A device the computer does not know is turned away before the protocol is asked, so this one is paired.
  const known = nacl.box.keyPair();
  broken.auth.completePairing(broken.auth.startPairing().code, known.publicKey, 'Phone');
  const ws = new WebSocket(`ws://127.0.0.1:${raw.port}${WS_PATH}`);
  ws.on('error', () => {});
  const closing = new Promise((resolve) => ws.once('close', (code) => resolve(code)));
  ws.once('open', () => ws.send(JSON.stringify(protocol.phoneHello(known, { mode: 'auth', name: 'Phone' }).message)));
  assert.equal(await closing, CLOSE.PROTOCOL);
  assert.ok(broken.logged.warn.some((line) => /Protocol error/.test(line)));
});

test('a connection to another path than the socket is cut', async (t) => {
  const { server } = build();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const ws = new WebSocket(`ws://127.0.0.1:${port}/elsewhere`);
  const failure = await new Promise((resolve) => ws.once('error', resolve));
  assert.match(failure.message, /socket hang up|Unexpected server response/);
});

// --- a port that cannot be used ---

test('a port that cannot be listened on for another reason than being busy says what the system said', async (t) => {
  const fake = Object.assign(new EventEmitter(), {
    listen() {
      setImmediate(() => fake.emit('error', Object.assign(new Error('listen EACCES: permission denied'), { code: 'EACCES' })));
    },
  });
  t.mock.method(http, 'createServer', () => fake);
  const { server } = build();
  const status = await server.start(80);
  assert.deepEqual([status.running, status.port, status.error], [false, 80, 'listen EACCES: permission denied']);
});

test('what else the port serves is asked before it answers that there is nothing', async (t) => {
  const web = (req, res) => {
    if (req.url !== '/mcp') return false;
    res.end('served');
    return true;
  };
  const { server } = build({ server: { web } });
  t.after(() => server.stop());
  const { port } = await server.start(0);
  const answers = await Promise.all(['/mcp', '/other'].map((url) => fetch(`http://127.0.0.1:${port}${url}`)));
  assert.deepEqual([await answers[0].text(), answers[0].status, answers[1].status], ['served', 200, 404]);
});
