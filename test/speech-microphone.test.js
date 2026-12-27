// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A microphone at its edges: what comes after its end, and an engine that does not even start.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { openMicrophone } = require(srcPaths.file('src/main/speech/microphone'));

function setUp(start, now) {
  const sent = [];
  const events = [];
  let hear = null;
  const engine = Object.fromEntries(
    ['audio', 'close', 'drop'].map((name) => [
      name,
      (stream) => {
        sent.push([name, stream]);
      },
    ]),
  );
  const microphone = openMicrophone(
    engine,
    async (listener) => {
      hear = listener;
      return start();
    },
    (event) => {
      events.push(event);
    },
    now,
  );
  return {
    microphone,
    sent,
    events,
    hear: (event) => {
      hear({ stream: 4, ...event });
    },
  };
}

test('after its end nothing it is told is passed on', async () => {
  const { microphone, events, hear, sent } = setUp(() => 4);
  const text = microphone.close();
  hear({ type: 'closed', text: 'fatto' });
  hear({ type: 'text', text: 'tardi', from: 0 });
  hear({ type: 'failed', message: 'tardi' });
  assert.equal(await text, 'fatto');
  microphone.cancel();
  assert.equal(await microphone.close(), 'fatto');
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  assert.deepEqual(events, []);
  assert.deepEqual(
    sent.map(([name]) => name),
    ['close', 'drop', 'close'],
  );
});

test('an engine that does not start ends the microphone, whatever was thrown', async () => {
  const { microphone, events, sent } = setUp(() => {
    throw new Error('no room for a process');
  });
  microphone.push(new Float32Array(1));
  await assert.rejects(microphone.close(), { name: 'SpeechError', code: 'engine-failed', message: 'no room for a process' });
  microphone.cancel();
  assert.deepEqual(events, [{ type: 'failed', code: 'engine-failed', message: 'no room for a process' }]);
  assert.deepEqual(sent, []);
});

test('a sentence says when its voice began, from the audio and not from when the engine was done with it', async () => {
  let time = 10_000;
  const { microphone, events, hear } = setUp(
    () => 4,
    () => time,
  );
  // Two seconds of audio, a tenth of a second at a time, while the engine loads its models.
  for (let i = 0; i < 20; i += 1) {
    time += 100;
    microphone.push(new Float32Array(1600));
  }
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  time = 25_000;
  hear({ type: 'text', text: 'sì', from: 8000 });
  hear({ type: 'called', text: 'fermati', from: 24_000 });
  assert.deepEqual(events, [
    { type: 'text', text: 'sì', startedAt: 10_500 },
    { type: 'called', text: 'fermati', startedAt: 11_500 },
  ]);
});

test('audio that stopped for a while does not make what follows older than it is', async () => {
  let time = 0;
  const { microphone, events, hear } = setUp(
    () => 4,
    () => time,
  );
  const push = (at, samples) => {
    time = at;
    microphone.push(new Float32Array(samples));
  };
  push(100, 1600);
  push(60_100, 1600);
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  hear({ type: 'text', text: 'dopo la pausa', from: 1600 });
  assert.equal(events[0].startedAt, 60_000);
  // Hours of listening: what is so old that it was forgotten is counted back from the oldest that is known.
  for (let i = 1; i <= 5000; i += 1) push(60_100 + i * 100, 1600);
  hear({ type: 'text', text: 'antico', from: 1600 });
  assert.equal(events[1].startedAt, 60_000);
});

test('what an engine says of audio nobody gave it began now', async () => {
  const { events, hear, microphone } = setUp(
    () => 4,
    () => 77,
  );
  await microphone.push(new Float32Array(0));
  hear({ type: 'text', text: 'chi parla?', from: 0 });
  assert.equal(events[0].startedAt, 77);
});

test('a sentence the engine had no time for is told', async () => {
  const { events, hear, microphone } = setUp(() => 4);
  microphone.push(new Float32Array(1));
  hear({ type: 'skipped' });
  assert.deepEqual(events, [{ type: 'skipped' }]);
});

test('it says when the engine is loaded and can hear', async () => {
  const { events, hear } = setUp(() => 4);
  hear({ type: 'opened' });
  assert.deepEqual(events, [{ type: 'opened' }]);
});
