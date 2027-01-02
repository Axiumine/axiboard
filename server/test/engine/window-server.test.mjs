// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A second window over the socket of the first, once it is let in (window-door.test.mjs): the same engine, a link of its
// own, and nothing once the first is gone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { test } from 'node:test';
import { readMessages, windowSocket } from '../../src/link/window-wire.ts';
import { attach, first, folder, knock, until } from '../support/windows.mjs';

test('a second window calls the engine as the first does, over a socket of the user alone', async (t) => {
  // A killed window leaves its socket behind.
  const dataDir = folder(t);
  fs.mkdirSync(path.dirname(windowSocket(dataDir)), { recursive: true });
  fs.writeFileSync(windowSocket(dataDir), '');
  const results = { 'get-projects': { result: ['harbor'] }, 'stop-session': { error: 'No such session' } };
  const { seen } = first(t, { dataDir, results });
  const engine = await attach(dataDir);
  t.after(() => engine.stop());
  assert.deepEqual([engine.version, engine.dataDir, engine.link.second], ['1.2.3', dataDir, true]);
  assert.deepEqual([engine.link.has('get-projects'), engine.link.has('launch-session')], [true, false]);
  assert.deepEqual(await engine.link.request('get-projects', true), ['harbor']);
  await assert.rejects(engine.link.request('stop-session', 'a'), /^Error: No such session$/);
  assert.deepEqual(await engine.link.computer('watch-file', '/w/a'), { ok: true });
  await assert.rejects(engine.link.computer('answer-place-folder', 1), /Not available on this computer/);
  assert.equal(fs.statSync(path.dirname(windowSocket(dataDir))).mode & 0o777, 0o700);
  await until(() => (fs.statSync(windowSocket(dataDir)).mode & 0o777) === 0o600);
  assert.equal(seen.closed, 0);
});

test('it gives up the download of the first window’s engine', async (t) => {
  let stopped = 0;
  const { dataDir } = first(t, {
    stopUpdate: () => {
      stopped += 1;
    },
  });
  const engine = await attach(dataDir);
  t.after(() => engine.stop());
  await engine.link.stopUpdate();
  assert.equal(stopped, 1);
});

test('it hears the events and the alerts, but not what moves the first window', async (t) => {
  const { dataDir, seen, emit } = first(t);
  const engine = await attach(dataDir);
  t.after(() => engine.stop());
  const events = [];
  const alerts = [];
  const off = engine.link.onEvent((event) => events.push(event));
  const offAlert = engine.onAlert((alert) => alerts.push(alert));
  emit('open-in-app', { kind: 'session' });
  emit('cli-busy-state', 'a', true);
  for (const alert of seen.alerts) alert({ title: 'Harbor', body: 'Needs you' });
  await until(() => events.length === 1 && alerts.length === 1);
  assert.deepEqual(events, [{ event: 'cli-busy-state', args: ['a', true] }]);
  assert.deepEqual(alerts, [{ title: 'Harbor', body: 'Needs you' }]);
  off();
  offAlert();
  emit('cli-busy-state', 'a', false);
  await engine.link.request('get-projects', true);
  assert.equal(events.length, 1);
});

test('as it goes, its link is closed and what it watched is let go', async (t) => {
  let answer;
  const slow = new Promise((resolve) => {
    answer = resolve;
  });
  const results = {
    'get-projects': () => slow,
    'stop-session': () => {
      throw 'not an Error';
    },
  };
  const { dataDir, seen } = first(t, { results });
  const engine = await attach(dataDir);
  await assert.rejects(engine.link.request('stop-session', 'a'), /not an Error/);
  for (const file of ['/w/a', '/w/b']) await engine.link.computer('watch-file', file);
  for (const file of ['/w/b', '/w/never']) await engine.link.computer('unwatch-file', file);
  const pending = assert.rejects(engine.link.request('get-projects', true), /first window of Axiboard Server ended/);
  await until(() => seen.asked.some(([name]) => name === 'get-projects'));
  await engine.stop();
  await pending;
  await until(() => seen.closed === 1);
  answer({ result: [] });
  await until(() => seen.asked.filter(([name]) => name === 'unwatch').length === 3);
  assert.deepEqual(seen.asked.at(-1), ['unwatch', '/w/a']);
  assert.deepEqual([seen.sinks.size, seen.alerts.size], [0, 0]);
  await assert.rejects(engine.link.request('get-projects', true), /ended/);
});

test('it ends with the first window, which lets go of it while its engine is there', async (t) => {
  const { dataDir, seen, stop } = first(t);
  const engine = await attach(dataDir);
  let ended = 0;
  engine.onEnd(() => {
    ended += 1;
  });
  stop();
  assert.deepEqual([seen.closed, seen.sinks.size, seen.alerts.size], [1, 0, 0]);
  await until(() => ended === 1);
  await engine.stop();
  assert.equal(seen.closed, 1);
});

test('what waits to be read by it is what the socket holds, and a file no longer watched is no error', async (t) => {
  const handlers = {
    'unwatch-file': () => {
      throw new Error('gone');
    },
  };
  const { dataDir, seen } = first(t, { handlers });
  const engine = await attach(dataDir);
  await engine.link.computer('watch-file', '/w/a');
  await engine.link.request('get-projects', true);
  assert.equal(typeof seen.client.bufferedAmount(), 'number');
  await engine.stop();
  await until(() => seen.closed === 1);
});

test('with no first window it says so', async (t) => {
  await assert.rejects(attach(folder(t)), /No Axiboard Server runs on the data folder/);
});

test('from a window that was let in, a line that is no call ends the connection', async (t) => {
  const { dataDir, seen } = first(t);
  for (const line of ['garbage', '7', '{"id":1}', '{"id":1,"method":"get-projects","params":7}']) {
    const window = knock(dataDir, '{"attach":"1.2.3"}\n');
    await until(() => window.heard().includes('"hello"'));
    window.socket.write(`${line}\n`);
    await window.closed;
  }
  await until(() => seen.closed === 4);
  assert.deepEqual([seen.closed, seen.asked, seen.sinks.size], [4, [], 0]);
});

test('a data folder too deep for a socket has no second window, and says so', async (t) => {
  const dataDir = folder(t, 'x'.repeat(120));
  const { seen } = first(t, { dataDir });
  await until(() => seen.warned.length === 1);
  await assert.rejects(attach(dataDir), /No Axiboard Server runs/);
});

test('a socket that cannot be closed to others is not served, and the first window goes on', async (t) => {
  const { dataDir, seen, stop } = first(t);
  // Gone before the socket is ready.
  fs.rmSync(path.dirname(windowSocket(dataDir)), { recursive: true });
  await until(() => seen.warned.length === 1);
  await assert.rejects(attach(dataDir), /No Axiboard Server runs/);
  stop();
});

test('where its folder cannot be made there is no second window, and the first goes on', async (t) => {
  const dataDir = folder(t);
  fs.writeFileSync(path.join(dataDir, 'server'), '');
  const { seen, stop } = first(t, { dataDir });
  assert.equal(seen.warned.length, 1);
  stop();
  await assert.rejects(attach(dataDir), /No Axiboard Server runs/);
});

test('what a first window says that is nothing it knows is left alone', async (t) => {
  const dataDir = folder(t);
  const file = windowSocket(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const say = (socket, ...messages) => socket.write(messages.map((message) => `${JSON.stringify(message)}\n`).join(''));
  const server = net.createServer((socket) => {
    readMessages(socket, ({ attach: version }) => {
      if (version !== undefined) say(socket, { hello: { version } });
      else say(socket, { id: 9 }, { id: 9, error: 'nobody asked' }, { event: 5, args: [] }, { event: 'x' }, { event: 'projects-changed', args: [null] }, { id: 1, ok: 'answered' });
    });
  });
  await new Promise((resolve) => {
    server.listen(file, resolve);
  });
  t.after(() => server.close());
  const engine = await attach(dataDir);
  t.after(() => engine.stop());
  assert.equal(engine.link.has('get-projects'), false);
  const events = [];
  engine.link.onEvent((event) => events.push(event.event));
  assert.equal(await engine.link.request('get-projects', true), 'answered');
  await until(() => events.length === 1);
  assert.deepEqual(events, ['projects-changed']);
});
