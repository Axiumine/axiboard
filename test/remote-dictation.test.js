// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation from a phone (remote-dictation.ts), called as a phone calls it:
// through the remote API, with a speech service that writes down what it hears.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { createRemoteApi } = require(paths.file('remote-api'));
const { offerDictation } = require(paths.file('remote-dictation'));
const { SpeechError } = require(paths.file('speech/microphone'));

const ID = 'a'.repeat(16);
const OTHER = 'b'.repeat(16);
const phone = (id = 'phone-1') => ({ device: { id, name: 'Phone' }, send: () => {}, bufferedAmount: () => 0 });
const sound = (...samples) => Buffer.from(Int16Array.from(samples).buffer).toString('base64');
const silence = (samples) => Buffer.alloc(samples * 2).toString('base64');
const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** The app's dictation, with every microphone it opened. */
function setUp(t, { isReady = async () => true, text = 'Ciao a tutti' } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  let passed = 0;
  t.mock.method(performance, 'now', () => passed);
  const microphones = [];
  const answer = (one) => {
    one.state = 'closed';
    if (text !== null) one.finish(text);
    return one.outcome;
  };
  const open = ({ mode, onEvent }) => {
    const one = { mode, onEvent, heard: [], state: 'open' };
    one.outcome = new Promise((finish, giveUp) => {
      Object.assign(one, { finish, giveUp });
    });
    one.outcome.catch(() => {});
    microphones.push(one);
    return {
      push: (samples) => {
        one.heard.push(...samples);
      },
      close: () => answer(one),
      cancel: () => {
        one.state = 'cancelled';
        one.giveUp(new SpeechError('cancelled', 'The dictation was cancelled'));
      },
    };
  };
  const dictation = offerDictation({ open, isReady });
  const api = createRemoteApi({ getHandler: () => null });
  const call = async (client, method, ...params) => {
    const { result, error } = await api.call(method, params, client);
    return error === undefined ? result : { error };
  };
  return {
    api,
    call,
    microphones,
    dictation,
    pass: (ms) => {
      passed += ms;
      t.mock.timers.tick(ms);
    },
  };
}

test('what a phone says comes back as text, and is a dictation: never a command', async (t) => {
  const { call, microphones } = setUp(t);
  const me = phone();
  assert.deepEqual(await call(me, 'start-dictation', ID), { ok: true });
  assert.deepEqual(await call(me, 'send-dictation-piece', ID, 0, sound(1, -2)), { ok: true });
  assert.deepEqual(await call(me, 'send-dictation-piece', ID, 1, sound(32767, -32768)), { ok: true });
  assert.deepEqual(await call(me, 'finish-dictation', ID, 2), { text: 'Ciao a tutti', isPartial: false });
  assert.deepEqual(
    microphones.map(({ mode, heard }) => ({ mode, heard })),
    [{ mode: 'dictation', heard: [1, -2, 32767, -32768] }],
  );
  assert.match((await call(me, 'finish-dictation', ID, 2)).error, /over/);
});

test('a phone hears whether there is an engine, and no when that cannot be told', async (t) => {
  assert.deepEqual(await setUp(t).call(phone(), 'get-dictation'), { isReady: true });
  t.mock.timers.reset();
  assert.deepEqual(await setUp(t, { isReady: async () => false }).call(phone(), 'get-dictation'), { isReady: false });
  t.mock.timers.reset();
  assert.deepEqual(
    await setUp(t, {
      isReady: async () => {
        throw new Error('no');
      },
    }).call(phone(), 'get-dictation'),
    { isReady: false },
  );
});

test('a piece that comes twice or before its turn breaks nothing', async (t) => {
  const { call, microphones } = setUp(t);
  const me = phone();
  await call(me, 'start-dictation', ID);
  for (const [at, value] of [
    [1, 20],
    [0, 10],
    [0, 99],
    [3, 40],
    [3, 99],
    [2, 30],
    [1, 99],
  ]) {
    assert.deepEqual(await call(me, 'send-dictation-piece', ID, at, sound(value)), { ok: true });
  }
  assert.deepEqual(microphones[0].heard, [10, 20, 30, 40]);
  assert.equal((await call(me, 'finish-dictation', ID, 4)).text, 'Ciao a tutti');
});

test('a piece that never came is said, and the text without it is not given', async (t) => {
  const { call, microphones } = setUp(t);
  const me = phone();
  await call(me, 'start-dictation', ID);
  await call(me, 'send-dictation-piece', ID, 1, sound(1));
  assert.match((await call(me, 'finish-dictation', ID, 2)).error, /did not arrive/);
  assert.equal(microphones[0].state, 'cancelled');
  // Nor are the pieces after a hole kept without end.
  await call(me, 'start-dictation', ID);
  assert.match((await call(me, 'send-dictation-piece', ID, 9, sound(1))).error, /did not arrive/);
  assert.equal(microphones[1].state, 'cancelled');
});

test('one dictation for each device: a new one takes the place of the last, and another device has its own', async (t) => {
  const { call, microphones } = setUp(t);
  const [me, you] = [phone(), phone('phone-2')];
  await call(me, 'start-dictation', ID);
  await call(you, 'start-dictation', ID);
  await call(me, 'start-dictation', OTHER);
  assert.deepEqual(
    microphones.map(({ state }) => state),
    ['cancelled', 'open', 'open'],
  );
  assert.match((await call(me, 'send-dictation-piece', ID, 0, sound(1))).error, /over/);
  await call(you, 'send-dictation-piece', ID, 0, sound(7));
  assert.deepEqual(microphones[1].heard, [7]);
});

test('a dictation that is being written is not lost to the next one, from another window of the same device', async (t) => {
  const { call, microphones } = setUp(t, { text: null });
  const [one, other] = [phone(), phone()];
  await call(one, 'start-dictation', ID);
  await call(one, 'send-dictation-piece', ID, 0, sound(1));
  const answer = call(one, 'finish-dictation', ID, 1);
  await settled();
  assert.match((await call(other, 'start-dictation', OTHER)).error, /still writing/);
  assert.match((await call(other, 'send-dictation-piece', OTHER, 0, sound(1))).error, /over/);
  assert.deepEqual(await call(other, 'cancel-dictation', OTHER), { ok: true });
  assert.deepEqual(
    microphones.map(({ state }) => state),
    ['closed'],
  );
  microphones[0].finish('Ciao a tutti');
  assert.deepEqual(await answer, { text: 'Ciao a tutti', isPartial: false });
  assert.deepEqual(await call(other, 'start-dictation', OTHER), { ok: true });
});

test('a window that listens is not cut short by another of the same device, and one that fell silent is', async (t) => {
  const { call, microphones, pass } = setUp(t);
  const [one, other] = [phone(), phone()];
  await call(one, 'start-dictation', ID);
  pass(4_000);
  await call(one, 'send-dictation-piece', ID, 0, sound(1));
  pass(4_000);
  assert.match((await call(other, 'start-dictation', OTHER)).error, /Another window is listening/);
  assert.deepEqual(await call(one, 'send-dictation-piece', ID, 1, sound(2)), { ok: true });
  assert.deepEqual(
    microphones.map(({ state, heard }) => [state, heard]),
    [['open', [1, 2]]],
  );
  assert.deepEqual(await call(phone('phone-2'), 'start-dictation', OTHER), { ok: true }, 'another device is not held back');
  pass(5_000);
  assert.deepEqual(await call(other, 'start-dictation', OTHER), { ok: true });
  assert.deepEqual(
    microphones.map(({ state }) => state),
    ['cancelled', 'open', 'open'],
  );
});

test('cancelled, or its connection gone, it is thrown away', async (t) => {
  const { call, microphones, dictation } = setUp(t);
  const me = phone();
  await call(me, 'start-dictation', ID);
  assert.deepEqual(await call(me, 'cancel-dictation', OTHER), { ok: true });
  assert.equal(microphones[0].state, 'open');
  assert.deepEqual(await call(me, 'cancel-dictation', ID), { ok: true });
  assert.deepEqual(await call(me, 'cancel-dictation', ID), { ok: true });
  await call(me, 'start-dictation', ID);
  dictation.clientClosed(phone());
  assert.deepEqual(
    microphones.map(({ state }) => state),
    ['cancelled', 'open'],
    'another connection of the same device',
  );
  dictation.clientClosed(me);
  dictation.clientClosed(me);
  assert.deepEqual(
    microphones.map(({ state }) => state),
    ['cancelled', 'cancelled'],
  );
});

test('a connection that goes while the text is written ends that too', async (t) => {
  const { call, dictation } = setUp(t, { text: null });
  const me = phone();
  await call(me, 'start-dictation', ID);
  const answer = call(me, 'finish-dictation', ID, 0);
  await settled();
  assert.match((await call(me, 'send-dictation-piece', ID, 0, sound(1))).error, /over/, 'nothing more is heard');
  dictation.clientClosed(me);
  assert.match((await answer).error, /cancelled/);
});

test('no more than two minutes, whether it is sound or time', async (t) => {
  const { call, microphones, pass } = setUp(t);
  const me = phone();
  await call(me, 'start-dictation', ID);
  for (let at = 0; at < 120; at += 1) {
    assert.deepEqual(await call(me, 'send-dictation-piece', ID, at, silence(16_000)), { ok: true });
    pass(1000);
  }
  assert.equal(microphones[0].state, 'open');
  for (let at = 120; at < 125; at += 1) await call(me, 'send-dictation-piece', ID, at, silence(16_000));
  assert.match((await call(me, 'send-dictation-piece', ID, 125, silence(16_000))).error, /two minutes/);
  assert.equal(microphones[0].state, 'cancelled');
  await call(me, 'start-dictation', ID);
  pass(149_000);
  assert.equal(microphones[1].state, 'open');
  pass(1000);
  assert.equal(microphones[1].state, 'cancelled', 'a phone that says nothing more');
});

test('a text that never comes is not waited for without end', async (t) => {
  const { call, microphones, pass } = setUp(t, { text: null });
  const me = phone();
  await call(me, 'start-dictation', ID);
  pass(140_000);
  const answer = call(me, 'finish-dictation', ID, 0);
  await settled();
  pass(119_000);
  assert.equal(microphones[0].state, 'closed');
  pass(1000);
  assert.match((await answer).error, /cancelled/);
});

test('pieces cannot come much faster than a voice', async (t) => {
  const { call, microphones, pass } = setUp(t);
  const me = phone();
  await call(me, 'start-dictation', ID);
  let at = 0;
  const send = async (count) => {
    let last;
    for (let i = 0; i < count; i += 1) {
      last = await call(me, 'send-dictation-piece', ID, at, sound(1));
      at += 1;
    }
    return last;
  };
  assert.deepEqual(await send(50), { ok: true }, 'the ones that waited for a slow link come together');
  pass(1000);
  assert.deepEqual(await send(20), { ok: true });
  assert.match((await send(1)).error, /too fast/);
  assert.equal(microphones[0].state, 'cancelled');
});

test('how fast they come is not measured by the clock of the day, which can be set', async (t) => {
  const { call } = setUp(t);
  const me = phone();
  await call(me, 'start-dictation', ID);
  t.mock.timers.setTime(0);
  for (let at = 0; at < 50; at += 1) assert.deepEqual(await call(me, 'send-dictation-piece', ID, at, sound(1)), { ok: true });
});

test('what is not a piece of sound is refused', async (t) => {
  const { call, microphones } = setUp(t);
  const me = phone();
  await call(me, 'start-dictation', ID);
  for (const params of [
    [ID, 0, 'è'],
    [ID, 0, ''],
    [ID, 0, silence(16_001)],
    [ID, -1, sound(1)],
    [ID, 0.5, sound(1)],
    ['short', 0, sound(1)],
    [ID, 0, 5],
  ]) {
    assert.match((await call(me, 'send-dictation-piece', ...params)).error, /Wrong parameter/, JSON.stringify(params).slice(0, 60));
  }
  assert.match((await call(me, 'send-dictation-piece', ID, 0, Buffer.alloc(3).toString('base64'))).error, /not sound/);
  assert.deepEqual(microphones[0].heard, []);
});

test("why it failed is said in the app's own words, as soon as the phone sends something more", async (t) => {
  for (const [code, said] of [
    ['no-model', /Download a dictation engine/],
    ['unavailable', /cannot write/],
    ['engine-failed', /stopped/],
  ]) {
    const { call, microphones } = setUp(t, { text: null });
    const me = phone();
    await call(me, 'start-dictation', ID);
    microphones[0].onEvent({ type: 'voice', speaking: true });
    microphones[0].onEvent({ type: 'failed', code, message: '/a/path and "what was said"' });
    const { error } = await call(me, 'send-dictation-piece', ID, 0, sound(1));
    assert.match(error, said);
    assert.doesNotMatch(error, /path|what was said/);
    assert.match((await call(me, 'send-dictation-piece', ID, 1, sound(1))).error, /over/);
    // The same when it falls while the text is written.
    await call(me, 'start-dictation', ID);
    const answer = call(me, 'finish-dictation', ID, 0);
    microphones[1].giveUp(new SpeechError(code, '/a/path and "what was said"'));
    assert.match((await answer).error, said);
    t.mock.timers.reset();
  }
});

test("a failure of another kind is the engine's", async (t) => {
  const { call, microphones } = setUp(t, { text: null });
  const me = phone();
  await call(me, 'start-dictation', ID);
  const answer = call(me, 'finish-dictation', ID, 0);
  microphones[0].giveUp(new Error('"what was said"'));
  assert.match((await answer).error, /stopped/);
});

test('a sentence the engine had no time for is not hidden', async (t) => {
  const { call, microphones } = setUp(t);
  const me = phone();
  await call(me, 'start-dictation', ID);
  microphones[0].onEvent({ type: 'skipped' });
  assert.deepEqual(await call(me, 'finish-dictation', ID, 0), { text: 'Ciao a tutti', isPartial: true });
});

test('what is said is written nowhere', async (t) => {
  const written = [];
  for (const name of ['log', 'info', 'warn', 'error', 'debug'])
    t.mock.method(console, name, (...args) => {
      written.push(args);
    });
  const fs = require('node:fs');
  for (const name of ['writeFileSync', 'writeFile', 'appendFileSync', 'openSync', 'createWriteStream'])
    t.mock.method(fs, name, (...args) => {
      written.push(args);
    });
  const { call } = setUp(t);
  const me = phone();
  await call(me, 'start-dictation', ID);
  await call(me, 'send-dictation-piece', ID, 0, sound(1));
  await call(me, 'finish-dictation', ID, 1);
  await call(me, 'finish-dictation', ID, 1);
  assert.deepEqual(written, []);
});
