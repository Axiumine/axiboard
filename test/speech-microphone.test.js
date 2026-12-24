// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A microphone at its edges: what comes after its end, and an engine that does not even start.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { openMicrophone } = require(srcPaths.file('src/main/speech/microphone'));

function setUp(start) {
  const sent = [];
  const events = [];
  let hear = null;
  const engine = Object.fromEntries(['audio', 'close', 'drop'].map((name) => [name, (stream) => { sent.push([name, stream]); }]));
  const microphone = openMicrophone(engine, async (listener) => { hear = listener; return start(); }, (event) => { events.push(event); });
  return { microphone, sent, events, hear: (event) => { hear({ stream: 4, ...event }); } };
}

test('after its end nothing it is told is passed on', async () => {
  const { microphone, events, hear, sent } = setUp(() => 4);
  const text = microphone.close();
  hear({ type: 'closed', text: 'fatto' });
  hear({ type: 'text', text: 'tardi' });
  hear({ type: 'failed', message: 'tardi' });
  assert.equal(await text, 'fatto');
  microphone.cancel();
  assert.equal(await microphone.close(), 'fatto');
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.deepEqual(events, []);
  assert.deepEqual(sent.map(([name]) => name), ['close', 'drop', 'close']);
});

test('an engine that does not start ends the microphone, whatever was thrown', async () => {
  const { microphone, events, sent } = setUp(() => { throw new Error('no room for a process'); });
  microphone.push(new Float32Array(1));
  await assert.rejects(microphone.close(), { name: 'SpeechError', code: 'engine-failed', message: 'no room for a process' });
  microphone.cancel();
  assert.deepEqual(events, [{ type: 'failed', code: 'engine-failed', message: 'no room for a process' }]);
  assert.deepEqual(sent, []);
});
