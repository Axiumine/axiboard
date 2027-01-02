// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the remote-access server does with the events for a phone that does not read (backlogVerdict and
// createBacklog in src/main/remote-limits.ts, sendEvent in src/main/remote-server.ts): what the phone can ask for
// again is left out, and when it is far behind and reads nothing for 30 seconds its connection ends and it
// connects again. A phone far behind that is still reading keeps its connection.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const nacl = require('tweetnacl');
const WebSocket = require('ws');

const { createRemoteProtocol } = require(srcPaths.file('shared/src/remote-protocol'));
const { createRemoteAuth } = require(srcPaths.file('remote-auth'));
const { createRemoteApi, allowEvent } = require(srcPaths.file('remote-api'));
const { createRemoteServer, WS_PATH } = require(srcPaths.file('remote-server'));
const { backlogVerdict, createBacklog } = require(srcPaths.file('remote-limits'));

const protocol = createRemoteProtocol(nacl);
const MiB = 1024 * 1024;

test('below 1 MiB everything is sent, above it only what the phone can ask for again is left out', () => {
  for (const event of ['task-output', 'cli-busy-state', 'projects-changed']) assert.equal(backlogVerdict(event, MiB), 'send', event);
  assert.equal(backlogVerdict('task-output', MiB + 1), 'skip');
  assert.equal(backlogVerdict('cli-busy-state', 16 * MiB), 'send');
  assert.equal(backlogVerdict('task-output', 40 * MiB), 'skip');
  assert.equal(backlogVerdict('cli-busy-state', 40 * MiB), 'send');
});

test('past 16 MiB the connection ends only when nothing has been read for 30 seconds', () => {
  let now = 0;
  const verdict = createBacklog(() => now);
  // What a phone asks for when it connects can wait past 16 MiB on a slow link: it is sent, not cut.
  assert.equal(verdict('cli-busy-state', 20 * MiB), 'send');
  assert.equal(verdict('task-output', 20 * MiB), 'skip');
  now = 29_999;
  assert.equal(verdict('cli-busy-state', 21 * MiB), 'send');
  now = 30_000;
  for (const event of ['task-output', 'cli-busy-state', 'projects-changed']) assert.equal(verdict(event, 21 * MiB), 'close', event);
});

test('a backlog that goes down is read, so it is not cut; one back under 16 MiB counts afresh', () => {
  let now = 0;
  const verdict = createBacklog(() => now);
  verdict('cli-busy-state', 40 * MiB);
  now = 25_000;
  assert.equal(verdict('cli-busy-state', 30 * MiB), 'send');
  now = 54_999;
  assert.equal(verdict('cli-busy-state', 31 * MiB), 'send');
  now = 55_000;
  assert.equal(verdict('cli-busy-state', 31 * MiB), 'close');

  const again = createBacklog(() => now);
  now = 0;
  again('cli-busy-state', 20 * MiB);
  now = 29_000;
  assert.equal(again('cli-busy-state', MiB), 'send');
  now = 40_000;
  assert.equal(again('cli-busy-state', 20 * MiB), 'send');
  now = 69_999;
  assert.equal(again('cli-busy-state', 20 * MiB), 'send');
  now = 70_000;
  assert.equal(again('cli-busy-state', 20 * MiB), 'close');
});

test('past 64 MiB the connection ends at once, however recent the backlog', () => {
  const verdict = createBacklog(() => 0);
  assert.equal(verdict('cli-busy-state', 64 * MiB), 'send');
  assert.equal(createBacklog(() => 0)('cli-busy-state', 64 * MiB + 1), 'close');
});

function build(now) {
  allowEvent('task-output');
  const settings = new Map();
  const auth = createRemoteAuth({
    nacl,
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
  });
  const warns = [];
  const log = { info() {}, error() {}, warn: (message) => warns.push(message) };
  const server = createRemoteServer({ protocol, auth, api: createRemoteApi({ getHandler: () => null }), log, appVersion: '9.9.9', desktopName: 'Test Mac', ...(now ? { now } : {}) });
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
        const answer = protocol.phoneAnswer(JSON.parse(data.toString()), pending, { device, desktopPublicKey: auth.identity().publicKey, pairingCode: null });
        phone.channel = answer.channel;
        ws.send(JSON.stringify(answer.message));
        return;
      }
      const message = phone.channel.open(data);
      if (message.event === 'remote-access-hello') resolve(phone);
      else phone.events.push([message.event, ...message.args]);
    });
    ws.on('close', (code) => {
      phone.closeCode = code;
      phone.onClose?.();
    });
  });
}

const closed = (phone) =>
  phone.closeCode
    ? Promise.resolve(phone.closeCode)
    : new Promise((resolve) => {
        phone.onClose = () => resolve(phone.closeCode);
      });
/** Waits until the phone has heard `count` events, however slow the computer is, and a moment more for one too many. */
async function heard(phone, count) {
  for (const end = performance.now() + 60_000; phone.events.length < count && performance.now() < end;) await new Promise((resolve) => setTimeout(resolve, 10));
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
  assert.deepEqual(phone.events, [
    ['task-output', '/p', 'build', 'one'],
    ['cli-busy-state', 's1', true],
  ]);
  waiting.bytes = 0;
  server.eventSink('task-output', ['/p', 'build', 'three']);
  await heard(phone, 3);
  assert.deepEqual(phone.events.at(-1), ['task-output', '/p', 'build', 'three']);
});

test('a phone far behind keeps its connection while it reads; once it has read nothing for 30 seconds the connection ends, once, and it connects again to a server that is as it was', async (t) => {
  const waiting = { bytes: 0 };
  stallServerSockets(t, waiting);
  const clock = { now: 1_000_000 };
  const { server, auth, warns } = build(() => clock.now);
  const { port } = await server.start(0);
  t.after(() => server.stop());
  const phone = await connectPhone(port, auth);
  waiting.bytes = 20 * MiB;
  server.eventSink('cli-busy-state', ['s1', true]);
  await heard(phone, 1);
  assert.deepEqual(phone.events, [['cli-busy-state', 's1', true]]);
  assert.equal(phone.closeCode, null);
  clock.now += 30_000;
  server.eventSink('process-exited', ['s1']);
  server.eventSink('cli-busy-state', ['s1', false]);
  assert.equal(await closed(phone), 1006);
  assert.deepEqual(phone.events, [['cli-busy-state', 's1', true]]);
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
  waiting.bytes = 65 * MiB;
  server.eventSink('projects-changed', ['sessions']);
  assert.equal(await closed(phone), 1006);
  const other = await connectPhone(port, auth);
  server.sendTo(auth.listDevices().at(-1).id, 'notification-sent', [{ id: 1 }]);
  assert.equal(await closed(other), 1006);
  assert.equal(warns.filter((line) => /too far behind/.test(line)).length, 2);
});
