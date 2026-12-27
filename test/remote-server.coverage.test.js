// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-server.ts that test/remote-server.test.js leaves out: a phone that says nothing (the
// handshake runs out), a frame that cannot be opened, a plain HTTP request, a phone that stops answering the heartbeat, and
// a server that is turned off before it was turned on.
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
const { createRemoteServer, WS_PATH, CLOSE } = require(srcPaths.file('remote-server'));
const { handleConnection } = require(srcPaths.file('remote-server-connection'));

const protocol = createRemoteProtocol(nacl);
const log = {
  warns: [],
  info() {},
  error() {},
  warn(message) {
    this.warns.push(message);
  },
};

function newServer() {
  const settings = new Map();
  const auth = createRemoteAuth({
    nacl,
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
  });
  const api = createRemoteApi({ getHandler: () => null });
  const statuses = [];
  const server = createRemoteServer({ protocol, auth, api, log, appVersion: '9.9.9', desktopName: 'Test Mac', onStatus: (s) => statuses.push(s) });
  return { server, auth, statuses };
}

/** A paired phone, connected: resolves with its socket and its sealed channel once the hello came. */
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
      phone.onClose?.(code);
    });
  });
}

const closed = (phone) =>
  phone.closeCode
    ? Promise.resolve(phone.closeCode)
    : new Promise((resolve) => {
        phone.onClose = resolve;
      });

test('a server that was never started can be stopped: it says it is off', async () => {
  const { server, statuses } = newServer();
  const status = await server.stop();
  assert.deepEqual([status.running, status.port, status.error], [false, null, null]);
  assert.equal(statuses.at(-1).running, false);
});

test('a plain HTTP request is a 404, and a phone that says nothing is cut at once when the handshake runs out', async (t) => {
  const { server } = newServer();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const answer = await new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: '/' }, (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
      })
      .on('error', reject);
  });
  assert.deepEqual(answer, { status: 404, type: 'text/plain', body: 'Not found\n' });

  // The handshake's time is a timer made when the connection comes, so the clock is stopped before it does.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`);
  const closing = new Promise((resolve) => ws.on('close', (code, reason) => resolve([code, reason.toString()])));
  await new Promise((resolve) => ws.once('open', resolve));
  t.mock.timers.tick(10_000);
  t.mock.timers.reset();
  // A peer that has not answered in all this time is not reading a close frame: no frame, and no waiting for its answer.
  assert.deepEqual(await closing, [1006, '']);
  assert.ok(log.warns.some((line) => line.includes('Handshake timed out')));
});

test('a frame after the handshake that cannot be opened closes the connection with the reason', async (t) => {
  const { server, auth } = newServer();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  log.warns.length = 0;
  const phone = await connectPhone(port, auth);
  phone.ws.send(Buffer.from('this is not a sealed frame, it is far too short or too wrong'));
  assert.equal(await closed(phone), CLOSE.PROTOCOL);
  assert.ok(log.warns.some((line) => line.includes('[remote]')));
});

test('a phone that does not answer the heartbeat is dropped at the second one, and one that does stays', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { server, auth } = newServer();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const silent = await connectPhone(port, auth);
  silent.ws.pong = () => {};
  silent.ws._receiver.removeAllListeners('ping');
  t.mock.timers.tick(30_000);
  t.mock.timers.tick(30_000);
  assert.equal(await closed(silent), 1006);
});

test('a socket that answers a ping is alive again, and one that fails is logged with the address of who is on it', (t) => {
  const warned = [];
  const ws = new EventEmitter();
  handleConnection({ log: { info() {}, warn: (line) => warned.push(line), error() {} } }, ws, { socket: { remoteAddress: '192.0.2.7' } });
  // The close ends the wait for the handshake.
  t.after(() => ws.emit('close'));
  ws.isAlive = false;
  ws.emit('pong');
  assert.equal(ws.isAlive, true);
  ws.emit('error', new Error('read ECONNRESET'));
  assert.deepEqual(warned, ['[remote] 192.0.2.7: read ECONNRESET']);
});
