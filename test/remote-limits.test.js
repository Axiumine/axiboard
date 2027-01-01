// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a connection may cost before the handshake is done (src/main/remote-limits.ts, and turnAway in
// src/main/remote-server.ts): a hello from a device the computer does not know costs no curve operation, a frame
// that is too big for a handshake ends the connection at once, and the connections that have not finished are few.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { setTimeout: sleep } = require('node:timers/promises');
const { EventEmitter } = require('node:events');
const nacl = require('tweetnacl');
const WebSocket = require('ws');

const { createRemoteProtocol } = require(srcPaths.file('shared/src/remote-protocol'));
const { createRemoteAuth } = require(srcPaths.file('remote-auth'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createRemoteServer, WS_PATH, CLOSE } = require(srcPaths.file('remote-server'));
const { createPreAuthGate, endUnfinished } = require(srcPaths.file('remote-limits'));

const protocol = createRemoteProtocol(nacl);

function build() {
  const settings = new Map();
  const auth = createRemoteAuth({
    nacl,
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
  });
  const seen = { challenges: 0, warns: [] };
  const counting = {
    ...protocol,
    desktopChallenge: (...args) => {
      seen.challenges += 1;
      return protocol.desktopChallenge(...args);
    },
  };
  const log = { info() {}, error() {}, warn: (message) => seen.warns.push(message) };
  const api = createRemoteApi({ getHandler: () => ({ fn: (_event, ...args) => args }) });
  const server = createRemoteServer({ protocol: counting, auth, api, log, appVersion: '9.9.9', desktopName: 'Test Mac' });
  return { server, auth, seen };
}

const until = async (condition) => {
  for (const end = performance.now() + 60_000; !condition() && performance.now() < end;) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(condition(), true, 'the condition came true');
};

/** Open a WebSocket and resolve once it is open; `received` collects the close code. */
function openSocket(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`);
  const socket = { ws, closeCode: null };
  ws.on('error', () => {});
  ws.on('close', (code) => {
    socket.closeCode = code;
  });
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
        const answer = protocol.phoneAnswer(JSON.parse(data.toString()), pending, { device, desktopPublicKey: auth.identity().publicKey, pairingCode: null });
        phone.channel = answer.channel;
        ws.send(JSON.stringify(answer.message));
        return;
      }
      const message = phone.channel.open(data);
      if (message.event === 'remote-access-hello') resolve(phone);
      else phone.replies.get(message.id)?.(message);
    });
    ws.on('close', (code) => {
      phone.closeCode = code;
    });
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
  for (const end = performance.now() + 60_000; !accepted && performance.now() < end;) {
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

// --- the end of a connection that did not finish ---

/** A text frame, masked as a client sends it: the first message of a peer that speaks WebSocket by hand. */
function maskedText(text) {
  const payload = Buffer.from(text);
  const mask = Buffer.from([1, 2, 3, 4]);
  const header = payload.length < 126 ? Buffer.from([0x81, 0x80 | payload.length]) : Buffer.from([0x81, 0x80 | 126, payload.length >> 8, payload.length & 255]);
  return Buffer.concat([header, mask, payload.map((byte, i) => byte ^ mask[i % 4])]);
}

test('connections that stall past the time of the handshake are cut at once, and their places are free at once', async (t) => {
  const { server } = build();
  const { port } = await server.start(0);
  const idle = [];
  t.after(async () => {
    for (const { socket } of idle) socket.destroy();
    await server.stop();
  });
  // The time of the handshake is a timer made when the connection comes: the clock is stopped before.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ended = [];
  for (let i = 0; i < 64; i++) {
    const connection = await rawUpgrade(port);
    assert.match(connection.answer, /^HTTP\/1\.1 101 /);
    ended.push(new Promise((resolve) => connection.socket.once('close', resolve)));
    idle.push(connection);
  }
  assert.match((await rawUpgrade(port)).answer, /^HTTP\/1\.1 429 /);
  t.mock.timers.tick(10_000);
  // None of them answers the close frame it would be sent, and none is waited for.
  assert.equal(await Promise.race([Promise.all(ended).then(() => 'cut'), sleep(2000).then(() => 'waiting')]), 'cut');
  const next = await rawUpgrade(port);
  assert.match(next.answer, /^HTTP\/1\.1 101 /);
  idle.push(next);
});

test('a phone that is told why gets its close frame, and a peer that does not answer it is cut a second later', async (t) => {
  const { server } = build();
  const { port } = await server.start(0);
  const { socket } = await rawUpgrade(port);
  t.after(async () => {
    socket.destroy();
    await server.stop();
  });
  const received = [];
  socket.on('data', (chunk) => received.push(chunk));
  const ended = new Promise((resolve) => socket.once('close', resolve));
  const started = Date.now();
  socket.write(maskedText(JSON.stringify(hello(nacl.box.keyPair()))));
  await until(() => received.length > 0);
  // An unserved close frame: code 4003 (unknown device), then the reason.
  const frame = Buffer.concat(received);
  assert.deepEqual([frame[0], frame.readUInt16BE(2), frame.subarray(4).toString()], [0x88, CLOSE.UNKNOWN_DEVICE, 'Unknown device']);
  assert.equal(await Promise.race([ended.then(() => 'cut'), sleep(4000).then(() => 'waiting')]), 'cut');
  assert.ok(Date.now() - started < 3000, 'cut after a second, not after the 30 seconds of a polite close');
});

test('a close frame that waits for its answer is followed by a cut, and a peer that answers is left alone; without a frame the cut is at once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = (closes = () => {}) => {
    const ws = new EventEmitter();
    ws.calls = [];
    ws.close = (...args) => {
      ws.calls.push(['close', ...args]);
      closes();
    };
    ws.terminate = () => ws.calls.push(['terminate']);
    return ws;
  };
  const waiting = fake();
  endUnfinished(waiting, { code: 4003, reason: 'Unknown device' });
  t.mock.timers.tick(999);
  assert.deepEqual(waiting.calls, [['close', 4003, 'Unknown device']]);
  t.mock.timers.tick(1);
  assert.deepEqual(waiting.calls, [['close', 4003, 'Unknown device'], ['terminate']]);

  const answered = fake();
  endUnfinished(answered, { code: 4005, reason: 'Pairing is not open' });
  answered.emit('close');
  t.mock.timers.tick(5000);
  assert.deepEqual(answered.calls, [['close', 4005, 'Pairing is not open']]);

  const silent = fake();
  endUnfinished(silent, null);
  assert.deepEqual(silent.calls, [['terminate']]);

  // A frame that cannot be made (a reason over the 123 bytes a close frame holds) is not waited for either.
  const refused = fake(() => {
    throw new SyntaxError('The message must not be greater than 123 bytes');
  });
  endUnfinished(refused, { code: 4002, reason: 'x'.repeat(200) });
  assert.deepEqual(refused.calls, [['close', 4002, 'x'.repeat(200)], ['terminate']]);
  t.mock.timers.tick(5000);
  assert.equal(refused.calls.length, 2);
});

test('an address gets 8 connections that have not finished, as a household is enough', () => {
  const gate = createPreAuthGate({ log: { warn() {} }, sharedAddress: () => false });
  const entered = Array.from({ length: 9 }, () => gate.enter(fakeSocket(), '10.0.0.5'));
  assert.deepEqual(entered, [true, true, true, true, true, true, true, true, false]);
});

// --- the gate itself ---

/** A socket as the gate sees it: events, a destroy that closes it. */
function fakeSocket() {
  const socket = new EventEmitter();
  socket.destroy = () => {
    socket.destroyed = true;
    socket.emit('close');
  };
  return socket;
}

test("the gate holds an address to its share, the tunnels' address to the total only, and gives a slot back at close or when the phone is known", () => {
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
  assert.deepEqual(
    tunnel.map((socket) => gate.enter(socket, '127.0.0.1')),
    [true, true, true, false],
  );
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
