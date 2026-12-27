// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The life of the remote-access server's listener (src/main/remote-listener.ts, through createRemoteServer): a fault
// after it listens, a stop while it starts, a restart after a failure, a heartbeat that belongs to its own server.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const nacl = require('tweetnacl');

const { createRemoteProtocol } = require(srcPaths.file('shared/src/remote-protocol'));
const { createRemoteAuth } = require(srcPaths.file('remote-auth'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createRemoteServer } = require(srcPaths.file('remote-server'));

const protocol = createRemoteProtocol(nacl);

function build() {
  const settings = new Map();
  const auth = createRemoteAuth({
    nacl,
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
  });
  const logged = { error: [], warn: [], info: [] };
  const log = { info: (m) => logged.info.push(m), warn: (m) => logged.warn.push(m), error: (m) => logged.error.push(m) };
  const server = createRemoteServer({ protocol, auth, api: createRemoteApi({ getHandler: () => null }), log, appVersion: '9.9.9', desktopName: 'Test Mac' });
  return { server, auth, logged };
}

/** The http servers the code under test makes, so a test can make one of them fail. */
function captureServers(t) {
  const made = [];
  const original = http.createServer;
  t.mock.method(http, 'createServer', (...args) => {
    const server = original(...args);
    made.push(server);
    return server;
  });
  return made;
}

const portIsFree = (port) =>
  new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, '0.0.0.0', () => probe.close(() => resolve(true)));
  });

test('a fault after the server listens is logged once for each message, and the server goes on', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const made = captureServers(t);
  const { server, logged } = build();
  const { port } = await server.start(0);
  const emfile = Object.assign(new Error('accept EMFILE'), { code: 'EMFILE' });
  assert.doesNotThrow(() => made[0].emit('error', emfile));
  assert.doesNotThrow(() => made[0].emit('error', emfile));
  assert.doesNotThrow(() => made[0].emit('error', new Error('accept ENFILE')));
  assert.deepEqual(
    logged.error.map((line) => line.replace(/^.*goes on: /, '')),
    ['accept EMFILE', 'accept ENFILE'],
  );
  // Still listening, still its own state, and its heartbeat reads its own sockets.
  assert.deepEqual([server.status().running, server.status().port, server.status().error], [true, port, null]);
  assert.doesNotThrow(() => t.mock.timers.tick(30_000));
  assert.equal((await new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: '/' }, resolve))).statusCode, 404);
  const stopped = await server.stop();
  assert.equal(stopped.running, false);
  assert.equal(await portIsFree(port), true, 'the port is free again, so a restart finds it');
  assert.equal((await server.start(port)).running, true);
  await server.stop();
});

test('stopping a server that is still starting leaves nothing listening', async () => {
  const { server } = build();
  const starting = server.start(0);
  const stopping = server.stop();
  const [started, stopped] = await Promise.all([starting, stopping]);
  assert.equal(stopped.running, false);
  assert.equal(server.status().running, false);
  assert.equal(await portIsFree(started.port), true);
});

test('a start that fails is forgotten, so the next one can listen', async (t) => {
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, '0.0.0.0', resolve));
  t.after(() => blocker.close());
  const { server } = build();
  t.after(() => server.stop());
  assert.match((await server.start(blocker.address().port)).error, /already in use/);
  assert.equal((await server.start(0)).running, true);
});

test('a start that fails after a stop does not make the server forget the one that came next', async (t) => {
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, '0.0.0.0', resolve));
  t.after(() => blocker.close());
  const { server } = build();
  t.after(() => server.stop());
  const failing = server.start(blocker.address().port);
  const stopping = server.stop();
  const { port } = await server.start(0);
  await Promise.all([failing, stopping]);
  assert.equal(await portIsFree(port), false, 'the server that came next listens');
  await server.stop();
  assert.equal(await portIsFree(port), true, 'and a stop still reaches it');
});

test('two starts at once are one server', async (t) => {
  const made = captureServers(t);
  const { server } = build();
  const [first, second] = await Promise.all([server.start(0), server.start(0)]);
  assert.deepEqual(first, second);
  assert.equal(made.length, 1);
  await server.stop();
});
