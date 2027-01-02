// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What a paired device says to the voice (remote-voice-said.ts): it is told of
// its own words alone, chooses only from its own lists, and says no yes in words.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { settled } = require('../testing/voice-app');
const { talkingTo } = require('../testing/voice-immediate');

const broadcast = require(paths.file('src/main/broadcast'));
const { createRemoteApi } = require(paths.file('remote-api'));
const { offerSaying } = require(paths.file('src/main/remote-voice-said'));

const turn = (change = {}) => ({ id: 1, said: 'open the tests', action: '', name: '', outcome: '', state: 'working', card: null, ...change });

/** A voice that is made up: `saying` is what it makes of what is said. */
function world(t, { saying = () => {}, picks = true } = {}) {
  const calls = [];
  const logged = [];
  let turns = [];
  let sink = () => {};
  const set = (next) => {
    turns = next;
    sink('voice-turns-changed', [turns]);
  };
  const immediate = {
    turns: () => turns,
    said: async (...args) => {
      calls.push(args);
      if (args[0] !== 'nothing begins') set([...turns, turn({ id: turns.length + 1, said: args[0] })]);
      await saying();
    },
    pick: async (...args) => (calls.push(['pick', ...args]), picks),
    stopThinking: () => calls.push(['stop']),
  };
  offerSaying({ immediate, addSink: (one) => (sink = one), log: { error: (...words) => logged.push(words) } });
  const told = [];
  t.after(
    broadcast.addSink((channel) => {
      if (channel === 'voice-changed') told.push(channel);
    }),
  );
  const api = createRemoteApi({ getHandler: () => null });
  const call = async (device, method, ...params) => {
    const { result, error } = await api.call(method, params, { device: { id: device, name: device } });
    return error ?? result;
  };
  return { calls, logged, told, set, call, other: () => sink('voice-board-changed', []), turns: () => turns };
}

test('what a device says is a command of its own, and each device is told of its own words', async (t) => {
  const { call, calls, set, turns } = world(t);
  set([turn({ said: 'said at the computer' })]);
  const said = await call('phone', 'say-to-voice', '  open the tests ');
  assert.deepEqual(said, [{ id: 2, said: 'open the tests', action: '', name: '', outcome: '', state: 'working', isThinking: false, card: null }]);
  assert.deepEqual([calls[0][0], typeof calls[0][1], calls[0][2]], ['open the tests', 'number', 'device']);
  await call('tablet', 'say-to-voice', 'stop');
  assert.deepEqual([(await call('phone', 'get-voice-turns')).map(({ id }) => id), (await call('tablet', 'get-voice-turns')).map(({ id }) => id), turns().length], [[2], [3], 3]);
});

test('nothing but spaces is no command, and one that is too long is refused', async (t) => {
  const { call, calls } = world(t);
  assert.deepEqual([await call('phone', 'say-to-voice', ' \n'), await call('phone', 'say-to-voice', 'nothing begins')], [[], []]);
  assert.match(await call('phone', 'say-to-voice', 'x'.repeat(4001)), /Wrong parameter 1/);
  assert.equal(calls.length, 1);
});

test('a list goes with its lines and not with what they open, and only the device that asked chooses', async (t) => {
  const { call, calls, set } = world(t);
  await call('phone', 'say-to-voice', 'open the notes');
  const rows = [{ text: 'Open', name: 'notes.md', detail: 'App', at: 5, opens: { path: '/Users/someone/notes.md' } }, { text: 'None' }];
  set([turn({ state: 'asks', isThinking: true, card: { title: 'Which one?', isChoice: true, rows } })]);
  const [told] = await call('phone', 'get-voice-turns');
  assert.deepEqual([told.isThinking, told.card], [true, { title: 'Which one?', isChoice: true, rows: [{ text: 'Open', name: 'notes.md', detail: 'App', at: 5 }, { text: 'None' }] }]);
  assert.deepEqual([await call('tablet', 'pick-for-voice', 1, 1), await call('phone', 'pick-for-voice', 1, 1)], [{ ok: false }, { ok: true }]);
  assert.deepEqual(calls.slice(1), [['pick', 1, 1, 'device']]);
  assert.match(await call('phone', 'pick-for-voice', 1, 0), /Wrong parameter 2/);
});

test('a list that is gone is said to be, and what is being done is stopped from any device', async (t) => {
  const { call, calls } = world(t, { picks: false });
  await call('phone', 'say-to-voice', 'open the notes');
  assert.deepEqual([await call('phone', 'pick-for-voice', 1, 1), await call('tablet', 'stop-voice-thinking')], [{ ok: false }, { ok: true }]);
  assert.deepEqual(calls.at(-1), ['stop']);
});

test('the devices are told when something of theirs changes, and of nothing said at the computer', async (t) => {
  const { call, set, other, told, turns } = world(t);
  set([turn()]);
  other();
  assert.equal(told.length, 0);
  await call('phone', 'say-to-voice', 'open the tests');
  const now = turns();
  set(now.map((one) => ({ ...one, outcome: 'Opened.' })));
  assert.equal(told.length, 1);
  set(now.map((one) => (one.id === 1 ? { ...one, outcome: 'x' } : { ...one, outcome: 'Opened.' })));
  assert.equal(told.length, 1, 'only what was said here changed');
  set([]);
  assert.deepEqual([told.length, await call('phone', 'get-voice-turns')], [2, []]);
});

test('what goes wrong is in the log without what was said', async (t) => {
  const { call, logged } = world(t, { saying: () => Promise.reject(new Error('broken')) });
  await call('phone', 'say-to-voice', 'open the tests');
  await settled();
  assert.equal(JSON.stringify(logged).includes('open the tests'), false);
  assert.equal(logged.length, 1);
});

test('with the real voice: a command of a device is done, and its yes in words counts for nothing', async () => {
  const { immediate, ran } = talkingTo();
  await immediate.said('apri le impostazioni', Date.now(), 'device');
  assert.equal(ran.length, 1);
  await immediate.said('apri login', Date.now(), 'device');
  const { id, card } = immediate.turns().at(-1);
  assert.equal(card.isChoice, true);
  await immediate.said('la prima', Date.now(), 'device');
  const answered = immediate.turns().at(-1);
  assert.deepEqual([ran.length, answered.state], [1, 'asks']);
  assert.equal(await immediate.pick(id, 1, 'device'), true);
  assert.equal(ran.length, 2);
  assert.equal(await immediate.pick(id, 1, 'device'), false, 'it was chosen already');
});
