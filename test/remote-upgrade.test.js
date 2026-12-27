// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the remote-access server does with an upgrade request before the handshake (src/main/remote-server.ts, admit):
// an address that is not an address, a socket that fails when nobody listens to it, a path that is not the socket's.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const { PassThrough } = require('node:stream');
const nacl = require('tweetnacl');

const { createRemoteProtocol } = require(srcPaths.file('shared/src/remote-protocol'));
const { createRemoteAuth } = require(srcPaths.file('remote-auth'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createRemoteServer } = require(srcPaths.file('remote-server'));

const protocol = createRemoteProtocol(nacl);

/** A running server, and the http server under it, so that a test can hand it a request of its own. */
async function running(t, options = {}) {
  const settings = new Map();
  const auth = createRemoteAuth({
    nacl,
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
  });
  const warns = [];
  const log = { info() {}, warn: (message) => warns.push(message), error() {} };
  const made = [];
  const original = http.createServer;
  t.mock.method(http, 'createServer', (...args) => {
    const server = original(...args);
    made.push(server);
    return server;
  });
  const server = createRemoteServer({ protocol, auth, api: createRemoteApi({ getHandler: () => null }), log, appVersion: '9.9.9', desktopName: 'Test Mac', ...options });
  const { port } = await server.start(0);
  t.after(() => server.stop());
  return { port, warns, httpServer: made[0] };
}

/** Send raw text to the server and collect what it answers until it ends the connection. */
function raw(port, text) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.write(text));
    const chunks = [];
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('error', reject);
    socket.on('close', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

const upgradeRequest = (target) => `GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`;

test('an address that is not an address is answered 400 and its connection ends, with no key needed', async (t) => {
  const crashes = [];
  const onCrash = (err) => crashes.push(err);
  process.on('uncaughtException', onCrash);
  t.after(() => process.off('uncaughtException', onCrash));
  const { port, warns } = await running(t);
  for (const target of ['//', '///', '//?k=1']) {
    const answer = await raw(port, upgradeRequest(target));
    assert.match(answer, /^HTTP\/1\.1 400 Bad Request\r\n/, target);
  }
  assert.deepEqual(crashes, []);
  assert.equal(warns.filter((line) => /bad request/.test(line)).length, 3);
});

test('a malformed escape in the query is still an address: the wrong key is turned away without a word, as is any other path', async (t) => {
  const { port } = await running(t, { accessKey: () => 'secret' });
  assert.equal(await raw(port, upgradeRequest('/remote?k=%')), '');
  assert.equal(await raw(port, upgradeRequest('/elsewhere?k=secret')), '');
});

test('a socket that fails before the WebSocket has it is logged, and does not end the app', async (t) => {
  const { warns, httpServer } = await running(t);
  const socket = new PassThrough();
  const request = { url: '//', socket: { remoteAddress: '192.168.1.40' }, headers: {} };
  assert.doesNotThrow(() => httpServer.emit('upgrade', request, socket, Buffer.alloc(0)));
  assert.doesNotThrow(() => socket.emit('error', new Error('write EPIPE')));
  assert.ok(warns.includes('[remote] 192.168.1.40: write EPIPE'));
});
