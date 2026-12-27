// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's side of the engine's process: started when it is needed, started again after it fell, closed when idle.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { FakeChild } = require('../testing/speech-fakes');
const { EngineProcess } = require(srcPaths.file('src/main/speech/engine-process'));

const FILES = { engine: '/engine.gguf', detector: '/detector.gguf' };
const OTHER = { engine: '/other.gguf', detector: '/detector.gguf' };
const DICTATION = { mode: 'dictation', language: 'it', vocabulary: ['Codex'] };
const IDLE = 1000;

function setUp() {
  const children = [];
  const failedToStart = [];
  const engine = new EngineProcess({
    fork: () => {
      const child = new FakeChild();
      children.push(child);
      return child;
    },
    idleMs: IDLE,
    onUnusable: (files) => {
      failedToStart.push(files);
    },
  });
  const open = (files = FILES, options = DICTATION) => {
    const events = [];
    const stream = engine.open(files, options, (event) => {
      events.push(event);
    });
    return { stream, events };
  };
  return { engine, children, failedToStart, open };
}

test('the first dictation starts the process and loads the models, and the next one finds them there', () => {
  const { children, open, engine } = setUp();
  const { stream } = open();
  const samples = new Float32Array(3);
  engine.audio(stream, samples);
  engine.close(stream);
  open();
  assert.equal(children.length, 1);
  assert.deepEqual(children[0].sent, [
    { type: 'load', ...FILES },
    { type: 'open', stream: 1, ...DICTATION },
    { type: 'audio', stream: 1, samples },
    { type: 'close', stream: 1 },
    { type: 'open', stream: 2, ...DICTATION },
  ]);
});

test('each dictation hears its own events, and none after its end', () => {
  const { children, open } = setUp();
  const first = open();
  const second = open();
  const [child] = children;
  child.answer({ type: 'loaded' });
  child.answer({ type: 'text', stream: first.stream, text: 'uno', from: 0 });
  child.answer({ type: 'closed', stream: first.stream, text: 'uno' });
  child.answer({ type: 'text', stream: first.stream, text: 'dopo', from: 0 });
  child.answer({ type: 'voice', stream: second.stream, speaking: true });
  child.answer({ odd: true });
  assert.deepEqual(first.events, [
    { type: 'text', stream: 1, text: 'uno', from: 0 },
    { type: 'closed', stream: 1, text: 'uno' },
  ]);
  assert.deepEqual(second.events, [{ type: 'voice', stream: 2, speaking: true }]);
});

test('a dropped dictation hears nothing more', () => {
  const { children, open, engine } = setUp();
  const { stream, events } = open();
  engine.drop(stream);
  engine.drop(stream);
  engine.audio(stream, new Float32Array(1));
  engine.close(stream);
  children[0].answer({ type: 'text', stream, text: 'tardi', from: 0 });
  assert.deepEqual(events, []);
  assert.deepEqual(children[0].types(), ['load', 'open', 'drop']);
});

test('when the process falls its dictations are told, and the next one starts another', () => {
  const { children, open, failedToStart } = setUp();
  const { events } = open();
  children[0].answer({ type: 'loaded' });
  children[0].exit(139);
  assert.deepEqual(events, [{ type: 'failed', stream: 1, message: 'The dictation engine stopped' }]);
  assert.deepEqual(failedToStart, []);
  open();
  assert.equal(children.length, 2);
  assert.deepEqual(children[1].types(), ['load', 'open']);
});

test('a process that falls while it loads the models points at the models', () => {
  const { children, open, failedToStart } = setUp();
  open();
  children[0].exit(134);
  assert.deepEqual(failedToStart, [FILES]);
});

test('an engine that cannot be used says why, and its process is closed', async () => {
  const { children, open, failedToStart } = setUp();
  const { events } = open();
  children[0].answer({ type: 'unusable', message: 'not a model' });
  assert.deepEqual(events, [{ type: 'failed', stream: 1, message: 'not a model' }]);
  assert.equal(children[0].killed, true);
  await Promise.resolve();
  assert.deepEqual(failedToStart, [FILES]);
  assert.equal(events.length, 1);
});

test('another engine takes the place of the one that is there', async () => {
  const { children, open } = setUp();
  const { events } = open();
  const next = open(OTHER);
  assert.equal(children.length, 2);
  assert.equal(children[0].killed, true);
  assert.deepEqual(events, [{ type: 'failed', stream: 1, message: 'The dictation engine was changed' }]);
  assert.deepEqual(children[1].sent[0], { type: 'load', ...OTHER });
  children[0].answer({ type: 'unusable', message: 'the last words of the old one' });
  await Promise.resolve();
  assert.equal(children[1].killed, false);
  children[1].answer({ type: 'text', stream: next.stream, text: 'eccomi', from: 0 });
  assert.equal(next.events.length, 1);
});

test('the graphics card is asked about once, and a process that was asked goes on to load the models', async () => {
  const { children, engine, open } = setUp();
  const first = engine.hasGpu();
  const second = engine.hasGpu();
  children[0].answer({ type: 'probed', gpu: true });
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.deepEqual(children[0].types(), ['probe']);
  open();
  assert.equal(children.length, 1);
  assert.deepEqual(children[0].types(), ['probe', 'load', 'open']);
  assert.equal(await engine.hasGpu(), true);
});

test('a computer that cannot say is asked again the next time', async () => {
  const { children, engine, failedToStart } = setUp();
  const refused = engine.hasGpu();
  children[0].answer({ type: 'unusable', message: 'no library' });
  await assert.rejects(refused, /no library/);
  const fell = engine.hasGpu();
  children[1].exit(1);
  await assert.rejects(fell, /The dictation engine stopped/);
  const answered = engine.hasGpu();
  children[2].answer({ type: 'probed', gpu: false });
  assert.equal(await answered, false);
  assert.deepEqual(failedToStart, []);
});

test('the models can be loaded before the first word', () => {
  const { children, engine, open } = setUp();
  engine.warmUp(FILES);
  engine.warmUp(FILES);
  open();
  assert.deepEqual(children[0].types(), ['load', 'open']);
});

test('after five minutes without work the process is closed', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { children, engine, open } = setUp();
  const { stream } = open();
  t.mock.timers.tick(IDLE - 1);
  engine.audio(stream, new Float32Array(1));
  t.mock.timers.tick(IDLE - 1);
  children[0].answer({ type: 'closed', stream, text: '' });
  t.mock.timers.tick(IDLE - 1);
  assert.equal(children[0].killed, false);
  t.mock.timers.tick(1);
  assert.equal(children[0].killed, true);
});

for (const mode of ['calls', 'all']) {
  test(`always listening, the process stays, and is closed after the listening ends (${mode})`, (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { children, engine, open } = setUp();
    const { stream } = open(FILES, { ...DICTATION, mode });
    t.mock.timers.tick(IDLE * 100);
    assert.equal(children[0].killed, false);
    engine.drop(stream);
    t.mock.timers.tick(IDLE);
    assert.equal(children[0].killed, true);
  });
}

test('stopping waits for the process to be gone, and only for one that uses the file', async () => {
  const { children, engine, open } = setUp();
  await engine.stop();
  const { events } = open();
  await engine.stopUsing('/other.gguf');
  assert.equal(children[0].killed, false);
  await engine.stopUsing(FILES.engine);
  assert.equal(children[0].killed, true);
  assert.deepEqual(events, [{ type: 'failed', stream: 1, message: 'The dictation engine stopped' }]);
});
