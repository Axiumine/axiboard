// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, jest, test } from '@jest/globals';
import nacl from 'tweetnacl';

import { ConnectionError, connectToDesktop, pairWithDesktop, RejectedError, RemoteClient, TimeoutError, UnansweredError, type ConnectionStatus, type DesktopLink } from '../client';
import { FakeDesktop } from '../testing/fake-desktop';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Slow, not racy: a reconnection waits for the client's real 1 s retry, then a whole
// handshake (key exchange and encryption in JavaScript). On a loaded machine that passes
// Jest's 5 s per test and the 3 s this file used to wait; the work is the same.
jest.setTimeout(30_000);
// The fake desktop answers at once or not at all (an unreachable address fails at once): the
// client's real 4 s connect timeout only cuts a handshake short on a loaded machine.
const CONNECT_TIMEOUT_MS = 20_000;

/** Wait until `check` holds; the handshake takes a while under Jest. */
async function until(check: () => boolean, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await wait(20);
  }
}

function linkTo(desktop: FakeDesktop, addresses = ['192.168.1.20']): DesktopLink {
  return { addresses, port: 47100, desktopKey: desktop.identity.publicKey };
}

/** Pair a phone with the fake desktop and return its key. */
async function pairedPhone(desktop: FakeDesktop) {
  const code = desktop.openPairing();
  const { device } = await pairWithDesktop(linkTo(desktop), code, 'Test phone', { socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS });
  return device;
}

test('pairing registers the phone and returns the desktop hello', async () => {
  const desktop = new FakeDesktop();
  const code = desktop.openPairing();
  const paired = await pairWithDesktop(linkTo(desktop), code, 'Alex iPhone', { socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS });
  expect(paired.hello.desktop).toBe('Test Mac');
  expect(paired.hello.device.name).toBe('Alex iPhone');
  expect(paired.address).toBe('192.168.1.20');
  expect(desktop.pairingCode).toBeNull();
});

test('a wrong or used pairing code is rejected with a message to act on', async () => {
  const desktop = new FakeDesktop();
  desktop.openPairing();
  await expect(pairWithDesktop(linkTo(desktop), nacl.randomBytes(32), 'Phone', { socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS })).rejects.toMatchObject({ reason: 'pairing-failed' });
  const closed = new FakeDesktop();
  await expect(pairWithDesktop(linkTo(closed), nacl.randomBytes(32), 'Phone', { socketFactory: closed.factory })).rejects.toThrow('The pairing code is no longer valid. Show a new one on the computer.');
});

test('a desktop without the key from the QR code is refused', async () => {
  const desktop = new FakeDesktop();
  const device = await pairedPhone(desktop);
  const impostor = { ...linkTo(desktop), desktopKey: nacl.box.keyPair().publicKey };
  await expect(connectToDesktop(impostor, { device, socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS })).rejects.toBeInstanceOf(RejectedError);
});

test('addresses that do not answer are skipped', async () => {
  const desktop = new FakeDesktop();
  const device = await pairedPhone(desktop);
  const link = linkTo(desktop, ['10.0.0.9', 'mac.local', '192.168.1.20']);
  const connection = await connectToDesktop(link, { device, socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS });
  expect(connection.address).toBe('192.168.1.20');
  connection.ws.close();
  desktop.reachable.clear();
  await expect(connectToDesktop(link, { device, socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS })).rejects.toThrow(/not reachable/);
});

test('requests get their replies, errors reject, and events arrive', async () => {
  const desktop = new FakeDesktop();
  const device = await pairedPhone(desktop);
  desktop.methods['get-projects'] = (archived: boolean) => [{ projectPath: '/p', archived }];
  desktop.methods['get-stats'] = () => {
    throw new Error('stats-cache.json is missing');
  };
  const events: any[] = [];
  const client = new RemoteClient({ link: linkTo(desktop), device, socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS, onEvent: (e, args) => events.push([e, ...args]) });
  await client.start();
  expect(client.status.state).toBe('online');
  await expect(client.request('get-projects', [true])).resolves.toEqual([{ projectPath: '/p', archived: true }]);
  await expect(client.request('get-stats')).rejects.toThrow('stats-cache.json is missing');
  await expect(client.request('open-external' as RemoteMethod)).rejects.toThrow(/Not available remotely/);
  desktop.emit('cli-busy-state', 's1', true);
  await wait(10);
  expect(events).toEqual([['cli-busy-state', 's1', true]]);
  client.stop();
});

test('a slow reply times out', async () => {
  const desktop = new FakeDesktop();
  const device = await pairedPhone(desktop);
  desktop.methods['get-usage'] = () => 1;
  const client = new RemoteClient({ link: linkTo(desktop), device, socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS, requestTimeoutMs: 1 });
  await client.start();
  desktop.receive = () => {}; // the computer stops answering
  // The request timeouts are timers: on a clock of the test's own, so a loaded machine
  // cannot stretch the 25 ms below to past the 50 ms timeout.
  jest.useFakeTimers();
  try {
    const quick = client.request('get-usage');
    jest.advanceTimersByTime(1);
    await expect(quick).rejects.toThrow('The computer took too long to answer.');
    // Told apart from a connection that is gone: the computer may still be at it.
    await expect(quick).rejects.toBeInstanceOf(TimeoutError);
    // A call known to be slow (a push) can wait longer.
    const slow = client.request('get-usage', [], { timeoutMs: 50 });
    await jest.advanceTimersByTimeAsync(20);
    let settled = false;
    slow.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    await jest.advanceTimersByTimeAsync(5);
    expect(settled).toBe(false);
    jest.advanceTimersByTime(25);
    await expect(slow).rejects.toThrow('The computer took too long to answer.');
  } finally {
    jest.useRealTimers();
  }
  client.stop();
});

test('a revoked phone stops trying and says why', async () => {
  const desktop = new FakeDesktop();
  const device = await pairedPhone(desktop);
  const statuses: ConnectionStatus[] = [];
  const client = new RemoteClient({ link: linkTo(desktop), device, socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS, onStatus: (s) => statuses.push(s) });
  await client.start();
  desktop.devices.clear();
  desktop.closeAll(4004, 'Device revoked');
  await until(() => client.status.state === 'rejected');
  expect(client.status).toEqual({ state: 'rejected', reason: 'revoked', message: 'This phone was removed on the computer. Pair it again.' });
  await expect(client.request('get-projects')).rejects.toThrow('Not connected');
  client.stop();
});

test('a dropped connection comes back on its own, through the address that worked', async () => {
  const desktop = new FakeDesktop();
  const device = await pairedPhone(desktop);
  desktop.reachable.add('mac.local');
  const client = new RemoteClient({ link: linkTo(desktop, ['10.0.0.9', '192.168.1.20', 'mac.local']), device, socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS });
  await client.start();
  desktop.connections = [];
  desktop.closeAll(1001, 'Remote access turned off');
  await until(() => client.status.state === 'offline');
  expect(client.status).toMatchObject({ state: 'offline', retryInMs: 1000, error: 'Access from phones was turned off on the computer' });
  await until(() => client.status.state === 'online');
  expect(desktop.connections).toEqual(['192.168.1.20']);
  client.stop();
});

test('a connection that keeps dropping soon after it opens waits longer each time; one that held waits as little as ever', async () => {
  const desktop = new FakeDesktop();
  const device = await pairedPhone(desktop);
  const clock = { now: 1_000_000 };
  const client = new RemoteClient({ link: linkTo(desktop), device, socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS, now: () => clock.now });
  await client.start();
  // The computer ends the connection a few seconds after it opens (it was too far behind), again and again.
  desktop.closeAll(1006);
  await until(() => client.status.state === 'offline');
  expect(client.status).toMatchObject({ state: 'offline', retryInMs: 1000 });
  await until(() => client.status.state === 'online');
  clock.now += 4_000;
  desktop.closeAll(1006);
  await until(() => client.status.state === 'offline');
  expect(client.status).toMatchObject({ state: 'offline', retryInMs: 2000 });
  await until(() => client.status.state === 'online');
  // This time the connection held: a drop now is an outage like any other.
  clock.now += 30_000;
  desktop.closeAll(1006);
  await until(() => client.status.state === 'offline');
  expect(client.status).toMatchObject({ state: 'offline', retryInMs: 1000 });
  client.stop();
});

const ends: [string, (desktop: FakeDesktop, client: RemoteClient) => void][] = [
  ['dropped', (desktop) => desktop.closeAll(1006)],
  ['closed on this side', (_desktop, client) => client.stop()],
];
test.each(ends)('what was asked of a connection that is %s ends as lost, not as late', async (_name, end) => {
  const desktop = new FakeDesktop();
  const device = await pairedPhone(desktop);
  const client = new RemoteClient({ link: linkTo(desktop), device, socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS });
  await client.start();
  desktop.receive = () => {}; // the computer does not answer
  const lost = client.request('get-usage').catch((error: unknown) => error);
  end(desktop, client);
  const error = await lost;
  expect(String(error)).toContain('The connection was lost');
  // It had left: the computer may have done it.
  expect(error).toBeInstanceOf(UnansweredError);
  expect(error).toBeInstanceOf(ConnectionError);
  expect(error).not.toBeInstanceOf(TimeoutError);
  client.stop();
});

/** A client whose computer holds its frames back until `wake`, as a stalled one does, and whose calls give up at once. */
async function stalled(desktop: FakeDesktop) {
  const device = await pairedPhone(desktop);
  const client = new RemoteClient({ link: linkTo(desktop), device, socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS, requestTimeoutMs: 1 });
  await client.start();
  const receive = desktop.receive.bind(desktop);
  const held: Parameters<FakeDesktop['receive']>[] = [];
  desktop.receive = (...frame) => void held.push(frame);
  const wake = () => {
    desktop.receive = receive;
    for (const frame of held.splice(0)) receive(...frame);
  };
  return { client, wake };
}

/** The error of a call that got no answer in its time. Not its `late` promise alone: an await would wait for that too. */
const unanswered = (client: RemoteClient, method: 'get-usage' | 'get-stats') =>
  client.request(method).then(
    () => null,
    (error: unknown) => error as TimeoutError,
  );

test('the answer that comes after the time of a call says what became of it', async () => {
  const desktop = new FakeDesktop();
  desktop.methods['get-usage'] = () => 7;
  desktop.methods['get-stats'] = () => {
    throw new Error('stats-cache.json is missing');
  };
  const { client, wake } = await stalled(desktop);
  const done = await unanswered(client, 'get-usage');
  const refused = await unanswered(client, 'get-stats');
  expect([done, refused]).toEqual([expect.any(TimeoutError), expect.any(TimeoutError)]);
  wake();
  await expect(done?.late).resolves.toBe(7);
  await expect(refused?.late).rejects.toThrow('stats-cache.json is missing');
  client.stop();
});

test('an answer that can no longer come leaves it unknown', async () => {
  const desktop = new FakeDesktop();
  const { client } = await stalled(desktop);
  const error = await unanswered(client, 'get-usage');
  client.stop();
  await expect(error?.late).rejects.toBeInstanceOf(UnansweredError);
  // What never left is not in doubt.
  const never = await client.request('get-usage').catch((error: unknown) => error);
  expect(never).toBeInstanceOf(ConnectionError);
  expect(never).not.toBeInstanceOf(UnansweredError);
});

test('a connection given up on is replaced, and the old one is not heard any more', async () => {
  const desktop = new FakeDesktop();
  const device = await pairedPhone(desktop);
  const events: any[] = [];
  const client = new RemoteClient({ link: linkTo(desktop), device, socketFactory: desktop.factory, connectTimeoutMs: CONNECT_TIMEOUT_MS, onEvent: (e) => events.push(e) });
  await client.start();
  const waiting = client.request('get-usage');
  client.restart();
  await expect(waiting).rejects.toThrow('The connection was lost');
  expect(client.status).toMatchObject({ state: 'offline', retryInMs: 1000 });
  await until(() => client.status.state === 'online');
  // The old socket's close arrives after the new connection: it changes nothing.
  await wait(20);
  expect(client.status.state).toBe('online');
  desktop.emit('cli-busy-state', 's1', true);
  await wait(10);
  expect(events).toEqual(['cli-busy-state']);
  client.stop();
});
