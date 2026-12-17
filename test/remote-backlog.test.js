// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the remote-access server does with the events for a phone that does not read (backlogVerdict in
// src/main/remote-limits.ts, sendEvent in src/main/remote-server.ts): what the phone can ask for again is left out,
// and when it is very far behind its connection ends and it connects again.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const nacl = require('tweetnacl');
const WebSocket = require('ws');

const { createRemoteProtocol } = require(srcPaths.file('shared/src/remote-protocol'));
const { createRemoteAuth } = require(srcPaths.file('remote-auth'));
const { createRemoteApi, allowEvent } = require(srcPaths.file('remote-api'));
const { createRemoteServer, WS_PATH } = require(srcPaths.file('remote-server'));
const { backlogVerdict } = require(srcPaths.file('remote-limits'));

const protocol = createRemoteProtocol(nacl);
const MiB = 1024 * 1024;

test('below 1 MiB everything is sent, above it only what the phone can ask for again is left out, above 16 MiB the connection ends', () => {
  for (const event of ['task-output', 'cli-busy-state', 'projects-changed']) assert.equal(backlogVerdict(event, MiB), 'send', event);
  assert.equal(backlogVerdict('task-output', MiB + 1), 'skip');
  assert.equal(backlogVerdict('cli-busy-state', 16 * MiB), 'send');
  assert.equal(backlogVerdict('task-output', 16 * MiB), 'skip');
  for (const event of ['task-output', 'cli-busy-state', 'projects-changed']) assert.equal(backlogVerdict(event, 16 * MiB + 1), 'close', event);
});

function build() {
  allowEvent('task-output');
  const settings = new Map();
  const auth = createRemoteAuth({
    nacl,
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
  });
  const warns = [];
  const log = { info() {}, error() {}, warn: (message) => warns.push(message) };
  const server = createRemoteServer({ protocol, auth, api: createRemoteApi({ getHandler: () => null }), log, appVersion: '9.9.9', desktopName: 'Test Mac' });
  return { server, auth, warns };
}

/** Make the sockets the server holds say that `waiting.bytes` are still to be sent to the phone. */
function stallServerSockets(t, waiting) {
  const original = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'bufferedAmount').get;
  t.mock.getter(WebSocket.prototype, 'bufferedAmount', function stalled() {
    return this._isServer ? waiting.bytes : original.call(this);
  });
}

/** A paired phone, connected: the events it hears, and its close code once it comes. */
function connectPhone(port, auth) {
  const device = nacl.box.keyPair();
  auth.completePairing(auth.startPairing().code, device.publicKey, 'Phone');
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`);
    const phone = { ws, events: [], closeCode: null };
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
      else phone.events.push([message.event, ...message.args]);
    });
    ws.on('close', (code) => { phone.closeCode = code; phone.onClose?.(); });
  });
}

const closed = (phone) => (phone.closeCode ? Promise.resolve(phone.closeCode) : new Promise((resolve) => { phone.onClose = () => resolve(phone.closeCode); }));
/** Waits until the phone has heard `count` events, however slow the computer is, and a moment more for one too many. */
async function heard(phone, count) {
  for (let i = 0; i < 500 && phone.events.length < count; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  await new Promise((resolve) => setTimeout(resolve, 20));
}

test('a phone that is behind is not sent task output, which it can read again, and still hears every other event', async (t) => {
  const waiting = { bytes: 0 };
  stallServerSockets(t, waiting);
  const { server, auth } = build();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const phone = await connectPhone(port, auth);
  server.eventSink('task-output', ['/p', 'build', 'one']);
  waiting.bytes = 2 * MiB;
  server.eventSink('task-output', ['/p', 'build', 'two']);
  server.eventSink('cli-busy-state', ['s1', true]);
  await heard(phone, 2);
  assert.deepEqual(phone.events, [['task-output', '/p', 'build', 'one'], ['cli-busy-state', 's1', true]]);
  waiting.bytes = 0;
  server.eventSink('task-output', ['/p', 'build', 'three']);
  await heard(phone, 3);
  assert.deepEqual(phone.events.at(-1), ['task-output', '/p', 'build', 'three']);
});

test('a phone that is very far behind has its connection ended, once, and connects again to a server that is as it was', async (t) => {
  const waiting = { bytes: 0 };
  stallServerSockets(t, waiting);
  const { server, auth, warns } = build();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const phone = await connectPhone(port, auth);
  waiting.bytes = 20 * MiB;
  server.eventSink('cli-busy-state', ['s1', true]);
  server.eventSink('process-exited', ['s1']);
  assert.equal(await closed(phone), 1006);
  assert.deepEqual(phone.events, []);
  assert.equal(warns.filter((line) => /too far behind/.test(line)).length, 1);
  waiting.bytes = 0;
  const again = await connectPhone(port, auth);
  server.sendTo(auth.listDevices().at(-1).id, 'notification-sent', [{ id: 1 }]);
  await heard(again, 1);
  assert.deepEqual(again.events, [['notification-sent', { id: 1 }]]);
});

test('the events that go to one device, and the projects-changed ones, are held to the same limits', async (t) => {
  const waiting = { bytes: 0 };
  stallServerSockets(t, waiting);
  const { server, auth, warns } = build();
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const phone = await connectPhone(port, auth);
  waiting.bytes = 20 * MiB;
  server.eventSink('projects-changed', ['sessions']);
  assert.equal(await closed(phone), 1006);
  const other = await connectPhone(port, auth);
  server.sendTo(auth.listDevices().at(-1).id, 'notification-sent', [{ id: 1 }]);
  assert.equal(await closed(other), 1006);
  assert.equal(warns.filter((line) => /too far behind/.test(line)).length, 2);
});
