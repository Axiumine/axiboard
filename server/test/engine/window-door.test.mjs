// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The way in of a second window: a code and nothing else until the person says yes in the first, one question at a time,
// none for a while after a no, and a greeting alone that is read.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAsker } from '../../src/engine/window-door.ts';
import { inSession, SESSION_MARK } from '../../src/link/window-wire.ts';
import { attach, first, knock, until } from '../support/windows.mjs';

const GREETING = '{"attach":"1.2.3"}\n';

const pause = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

test('until the yes it gets a code and nothing else, and what it asks for is not done', async (t) => {
  const { dataDir, seen, emit } = first(t, { person: 'silent' });
  const window = knock(dataDir, GREETING);
  await until(() => seen.asks.length === 1);
  emit('cli-busy-state', 'a', true);
  for (const alert of seen.alerts) alert({ title: 'Harbor', body: 'Needs you' });
  await until(() => window.heard().endsWith('\n'));
  const [{ code }] = seen.asks;
  assert.match(code, /^[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(window.heard(), `{"code":"${code}"}\n`);
  assert.deepEqual([seen.sinks.size, seen.alerts.size], [0, 0]);
  window.socket.write('{"id":1,"kind":"request","method":"get-projects","params":[]}\n');
  await window.closed;
  await until(() => seen.asks[0].withdrawn);
  assert.deepEqual([seen.asked, seen.closed, window.heard()], [[], 0, `{"code":"${code}"}\n`]);
});

test('a yes lets it in, and the code it shows is the one asked about', async (t) => {
  const { dataDir, seen } = first(t, { person: 'silent' });
  const codes = [];
  const coming = attach(dataDir, '1.2.3', codes);
  await until(() => seen.asks.length === 1 && codes.length === 1);
  assert.deepEqual(codes, [seen.asks[0].code]);
  assert.equal(seen.sinks.size, 0);
  seen.asks[0].answer(true);
  const engine = await coming;
  t.after(() => engine.stop());
  // A second answer to the same question changes nothing.
  seen.asks[0].answer(false);
  await engine.link.request('get-projects', true);
  assert.deepEqual([seen.sinks.size, seen.asks[0].withdrawn], [1, true]);
});

test('a no lets nothing in, and the next question waits a little', async (t) => {
  const { dataDir, seen } = first(t, { person: 'silent', waits: { greet: 5000, lapse: 5000, calm: 300 } });
  const refused = assert.rejects(attach(dataDir), /^Error: Not let in: the answer in the first window was no\.$/);
  await until(() => seen.asks.length === 1);
  seen.asks[0].answer(false);
  await refused;
  await assert.rejects(attach(dataDir), /just not let in\. Try again in 1 s\./);
  assert.deepEqual([seen.asks.length, seen.sinks.size, seen.asked], [1, 0, []]);
  await pause(350);
  const again = attach(dataDir);
  await until(() => seen.asks.length === 2);
  seen.asks[1].answer(true);
  await (await again).stop();
});

test('with no answer in time the question goes away', async (t) => {
  const { dataDir, seen } = first(t, { person: 'silent', waits: { greet: 5000, lapse: 60, calm: 1 } });
  await assert.rejects(attach(dataDir), /nobody said yes in the first window in time/);
  assert.deepEqual([seen.asks[0].withdrawn, seen.sinks.size], [true, 0]);
  seen.asks[0].answer(true);
  assert.equal(seen.sinks.size, 0);
});

test('one window is asked about at a time', async (t) => {
  const { dataDir, seen } = first(t, { person: 'silent' });
  const one = attach(dataDir);
  await until(() => seen.asks.length === 1);
  await assert.rejects(attach(dataDir), /Another window already asks to be let in/);
  assert.equal(seen.asks.length, 1);
  seen.asks[0].answer(true);
  await (await one).stop();
});

test('one that leaves takes its question with it, and counts as not let in', async (t) => {
  const { dataDir, seen } = first(t, { person: 'silent' });
  const window = knock(dataDir, GREETING);
  await until(() => seen.asks.length === 1);
  window.socket.destroy();
  await until(() => seen.asks[0].withdrawn);
  await assert.rejects(attach(dataDir), /just not let in\. Try again in 30 s\./);
  assert.equal(seen.sinks.size, 0);
});

test('a first window that stops while it asks lets nothing in', async (t) => {
  const { dataDir, seen, stop } = first(t, { person: 'silent' });
  const coming = assert.rejects(attach(dataDir), /first window of Axiboard Server ended/);
  await until(() => seen.asks.length === 1);
  stop();
  await coming;
  await until(() => seen.asks[0].withdrawn);
  assert.equal(seen.sinks.size, 0);
});

test('while the first window cannot ask, nothing comes in', async (t) => {
  const { dataDir, seen } = first(t, { person: 'absent' });
  await assert.rejects(attach(dataDir), /not ready to ask you yet/);
  assert.equal(seen.sinks.size, 0);
});

test('a window of another version is not asked about', async (t) => {
  const { dataDir, seen } = first(t);
  await assert.rejects(attach(dataDir, '2.0.0'), /is version 1\.2\.3, and this one is 2\.0\.0/);
  assert.deepEqual(seen.asks, []);
});

test('what is no greeting ends the connection with no question', async (t) => {
  const { dataDir, seen } = first(t, { waits: { greet: 200, lapse: 5000, calm: 1 } });
  for (const text of ['garbage\n', '7\n', '{"attach":1}\n', `${GREETING}{}\n`, `{"attach":"${'1'.repeat(300)}"}\n`]) {
    const window = knock(dataDir, text);
    await window.closed;
    assert.equal(window.heard(), '', text);
  }
  // One that never ends its line, or never says anything, does not stay.
  await Promise.all([knock(dataDir, '{"attach"').closed, knock(dataDir).closed]);
  assert.deepEqual([seen.asks, seen.sinks.size], [[], 0]);
});

test('the one who asks is the interface, while it is there', () => {
  const asker = createAsker();
  assert.equal(asker.current(), null);
  const listener = () => () => undefined;
  const stop = asker.listen(listener);
  assert.equal(asker.current(), listener);
  stop();
  assert.equal(asker.current(), null);
});

test('a terminal of a session is told by its mark or by the token of its tools', () => {
  assert.equal(inSession({ [SESSION_MARK]: '1' }), true);
  assert.equal(inSession({ AXIBOARD_MCP_TOKEN_0a: 'x' }), true);
  assert.equal(inSession({ AXIBOARD_DATA_DIR: '/made/up', TERM: 'xterm' }), false);
});
