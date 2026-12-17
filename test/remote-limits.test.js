// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a connection may cost before the handshake is done (src/main/remote-limits.ts, and turnAway in
// src/main/remote-server.ts): a hello from a device the computer does not know costs no curve operation, a frame
// that is too big for a handshake ends the connection at once, and the connections that have not finished are few.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { EventEmitter } = require('node:events');
const nacl = require('tweetnacl');
const WebSocket = require('ws');

const { createRemoteProtocol } = require(srcPaths.file('shared/src/remote-protocol'));
const { createRemoteAuth } = require(srcPaths.file('remote-auth'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createRemoteServer, WS_PATH, CLOSE } = require(srcPaths.file('remote-server'));
const { createPreAuthGate } = require(srcPaths.file('remote-limits'));

const protocol = createRemoteProtocol(nacl);

function build() {
  const settings = new Map();
  const auth = createRemoteAuth({
    nacl,
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
  });
  const seen = { challenges: 0, warns: [] };
  const counting = { ...protocol, desktopChallenge: (...args) => { seen.challenges += 1; return protocol.desktopChallenge(...args); } };
  const log = { info() {}, error() {}, warn: (message) => seen.warns.push(message) };
  const api = createRemoteApi({ getHandler: () => ({ fn: (_event, ...args) => args }) });
  const server = createRemoteServer({ protocol: counting, auth, api, log, appVersion: '9.9.9', desktopName: 'Test Mac' });
  return { server, auth, seen };
}

const until = async (condition) => {
  for (let i = 0; i < 300 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(condition(), true, 'the condition came true');
};

/** Open a WebSocket and resolve once it is open; `received` collects the close code. */
function openSocket(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`);
  const socket = { ws, closeCode: null };
  ws.on('error', () => {});
  ws.on('close', (code) => { socket.closeCode = code; });
  return new Promise((resolve) => ws.once('open', () => resolve(socket)));
}

/** A paired phone, connected: its socket, its sealed channel and the close code once it comes. */
function connectPhone(port, auth) {
  const device = nacl.box.keyPair();
  auth.completePairing(auth.startPairing().code, device.publicKey, 'Phone');
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`);
    const phone = { ws, closeCode: null, replies: new Map() };
    let pending = null;
    ws.on('open', () => {
      const hello = protocol.phoneHello(device, { mode: 'auth', name: 'Phone' });
      pending = hello.state;
      ws.send(JSON.stringify(hello.message));
    });
    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        const answer = protocol.phoneAnswer(JSON.parse(data.toString()), pending, device, auth.identity().publicKey, null);
        phone.channel = answer.channel;
        ws.send(JSON.stringify(answer.message));
        return;
      }
      const message = phone.channel.open(data);
      if (message.event === 'remote-access-hello') resolve(phone);
      else phone.replies.get(message.id)?.(message);
    });
    ws.on('close', (code) => { phone.closeCode = code; });
  });
}

/** What the server does with a first message, as a hello: the close code it answers. */
async function sendFirst(port, message) {
  const socket = await openSocket(port);
  socket.ws.send(JSON.stringify(message));
  await until(() => socket.closeCode !== null);
  return socket.closeCode;
}

const hello = (device, extra = {}) => ({ ...protocol.phoneHello(device, { mode: 'auth', name: 'Phone' }).message, ...extra });

// --- a hello from a device that is not known ---

test('a hello from a device the computer does not know is turned away before the handshake does any curve operation', async (t) => {
  const { server, auth, seen } = build();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  assert.equal(await sendFirst(port, hello(nacl.box.keyPair())), CLOSE.UNKNOWN_DEVICE);
  assert.equal(await sendFirst(port, hello(nacl.box.keyPair(), { mode: 'pair' })), CLOSE.PAIRING_FAILED);
  assert.equal(seen.challenges, 0);
  // A known device, and a pairing that is open, go to the protocol.
  const phone = await connectPhone(port, auth);
  assert.equal(seen.challenges, 1);
  auth.startPairing();
  const pairing = await openSocket(port);
  pairing.ws.send(JSON.stringify(hello(nacl.box.keyPair(), { mode: 'pair' })));
  await until(() => seen.challenges === 2);
  phone.ws.close();
});

test('a message that is not a good hello is for the protocol to refuse, as before', async (t) => {
  const { server, seen } = build();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const good = hello(nacl.box.keyPair());
  const bad = [null, 7, {}, { ...good, t: 'proof' }, { ...good, v: 99 }, { ...good, mode: 'other' }, { ...good, device: 'not base64!' }, { ...good, device: 'AAAA' }, { ...good, device: 4 }];
  for (const message of bad) assert.equal(await sendFirst(port, message), CLOSE.PROTOCOL, JSON.stringify(message));
  assert.equal(seen.challenges, bad.length);
});

// --- the size of what comes before the handshake ---

test('frames that are too big for a handshake end the connection at once, and a known phone may send a big one', async (t) => {
  const { server, auth, seen } = build();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const flood = await openSocket(port);
  flood.ws.send(Buffer.alloc(9 * 1024, 65));
  await until(() => flood.closeCode !== null);
  assert.equal(flood.closeCode, 1006);
  assert.ok(seen.warns.some((line) => /more than 8192 bytes before the handshake/.test(line)));

  const phone = await connectPhone(port, auth);
  const reply = new Promise((resolve) => phone.replies.set(1, resolve));
  phone.ws.send(phone.channel.seal({ id: 1, method: 'get-projects', params: ['x'.repeat(500_000)] }));
  assert.match((await reply).error, /Wrong parameter 1 for get-projects/);
  assert.equal(phone.closeCode, null);
  phone.ws.close();
});

// --- the number of connections that have not finished ---

/** Open an HTTP upgrade by hand: resolves with what the server answered first, and the socket. */
function rawUpgrade(port) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(`GET ${WS_PATH} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
    });
    socket.once('data', (chunk) => resolve({ socket, answer: chunk.toString('utf8') }));
    socket.on('error', reject);
  });
}

test('at most 64 connections at once may be waiting to finish their handshake, and a slot comes back when one ends', async (t) => {
  const { server, seen } = build();
  const { port } = await server.start(0);
  const idle = [];
  t.after(async () => {
    for (const { socket } of idle) socket.destroy();
    await server.stop();
  });
  for (let i = 0; i < 64; i++) {
    const connection = await rawUpgrade(port);
    assert.match(connection.answer, /^HTTP\/1\.1 101 /);
    idle.push(connection);
  }
  const turnedAway = await rawUpgrade(port);
  assert.match(turnedAway.answer, /^HTTP\/1\.1 429 Too Many Requests\r\n/);
  assert.ok(seen.warns.some((line) => /too many connections/.test(line)));
  idle.pop().socket.destroy();
  let accepted = null;
  for (let i = 0; i < 100 && !accepted; i++) {
    const attempt = await rawUpgrade(port);
    if (/^HTTP\/1\.1 101 /.test(attempt.answer)) accepted = attempt;
    else {
      attempt.socket.destroy();
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  assert.ok(accepted, 'a slot came back once the connection ended');
  idle.push(accepted);
});

// --- the gate itself ---

/** A socket as the gate sees it: events, a destroy that closes it. */
function fakeSocket() {
  const socket = new EventEmitter();
  socket.destroy = () => { socket.destroyed = true; socket.emit('close'); };
  return socket;
}

test('the gate holds an address to its share, the tunnels\' address to the total only, and gives a slot back at close or when the phone is known', () => {
  const warns = [];
  const gate = createPreAuthGate({ log: { warn: (line) => warns.push(line) }, sharedAddress: (address) => address === '127.0.0.1', maxTotal: 5, maxPerAddress: 2, maxBytes: 100 });
  const [a1, a2, a3] = [fakeSocket(), fakeSocket(), fakeSocket()];
  assert.deepEqual([gate.enter(a1, '10.0.0.5'), gate.enter(a2, '10.0.0.5'), gate.enter(a3, '10.0.0.5')], [true, true, false]);
  assert.equal(gate.enter(fakeSocket(), '10.0.0.6'), true);
  // A phone that is known gives its slot back, and its socket is no longer counted.
  gate.leave(a1);
  gate.leave(a1);
  a1.emit('data', Buffer.alloc(500));
  assert.equal(a1.destroyed, undefined);
  assert.equal(gate.enter(a3, '10.0.0.5'), true);
  // Its address is gone from the count once nothing is left of it.
  a2.destroy();
  a3.destroy();
  assert.equal(gate.enter(fakeSocket(), '10.0.0.5'), true);
  // The tunnels' address has no share, only the total.
  const tunnel = [fakeSocket(), fakeSocket(), fakeSocket(), fakeSocket()];
  assert.deepEqual(tunnel.map((socket) => gate.enter(socket, '127.0.0.1')), [true, true, true, false]);
  // An address that is not known is one address.
  const strange = createPreAuthGate({ log: { warn() {} }, sharedAddress: () => false, maxPerAddress: 1 });
  assert.deepEqual([strange.enter(fakeSocket(), undefined), strange.enter(fakeSocket(), undefined)], [true, false]);
  // Bytes are counted for the whole of the handshake, and the connection is cut when they pass the limit.
  const talker = fakeSocket();
  const small = createPreAuthGate({ log: { warn: (line) => warns.push(line) }, sharedAddress: () => false, maxBytes: 100 });
  small.enter(talker, '10.0.0.9');
  talker.emit('data', Buffer.alloc(60));
  assert.equal(talker.destroyed, undefined);
  talker.emit('data', '0123456789'.repeat(5));
  assert.equal(talker.destroyed, true);
  assert.deepEqual(warns, ['[remote] 10.0.0.9: more than 100 bytes before the handshake']);
});
