// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One microphone and those who use it: a command, a dictation, a try, and the wait for the app's name.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { setUp, LOUD, settled, page } = require('./helpers/listening-world');
const { SpeechError } = require(srcPaths.file('src/main/speech/microphone'));

test('a command: the microphone opens, closes after the voice, and what was said goes on with the moment it began', async (t) => {
  const { listener, engine, hardware, commands, wait, state } = setUp(t);
  listener.openCommand();
  assert.deepEqual([hardware.isOpen, engine().mode, state().mode, state().isReady], [true, 'dictation', 'command', false]);
  engine().tell({ type: 'opened' });
  assert.equal(state().isReady, true);
  assert.equal(state().isHearing, false);
  listener.heard(LOUD);
  assert.deepEqual([engine().heard, state().isHearing], [160, true]);
  engine().tell({ type: 'voice', speaking: true });
  assert.equal(state().isSpeaking, true);
  wait(30_000);
  assert.equal(hardware.isOpen, true, 'as long as the voice goes on');
  engine().tell({ type: 'text', text: 'Apri il terminale', startedAt: 700 });
  engine().tell({ type: 'text', text: 'del progetto', startedAt: 900 });
  engine().tell({ type: 'voice', speaking: false });
  wait(599);
  assert.equal(hardware.isOpen, true);
  wait(1);
  assert.deepEqual([hardware.isOpen, engine().isClosed, state().mode, state().isWriting], [false, true, 'command', true]);
  listener.heard(LOUD);
  assert.equal(engine().heard, 160, 'what comes after the end is not heard');
  engine().write('Apri il terminale del progetto');
  await settled();
  assert.deepEqual(commands, [{ text: 'Apri il terminale del progetto', startedAt: 700, by: 'hand' }]);
  assert.deepEqual([state().mode, state().isWriting, state().problem], ['off', false, null]);
});

test('a pause in a command does not end it', (t) => {
  const { listener, engine, hardware, wait } = setUp(t);
  listener.openCommand();
  engine().tell({ type: 'opened' });
  engine().tell({ type: 'voice', speaking: true });
  engine().tell({ type: 'voice', speaking: false });
  wait(400);
  engine().tell({ type: 'voice', speaking: true });
  wait(5000);
  assert.equal(hardware.isOpen, true);
});

test('nobody speaks: the microphone closes, but not before the engine can hear', async (t) => {
  const { listener, engine, hardware, commands, wait, state } = setUp(t);
  listener.openCommand();
  wait(20_000);
  assert.equal(hardware.isOpen, true, 'the models still load');
  engine().tell({ type: 'opened' });
  wait(8000);
  assert.equal(hardware.isOpen, false);
  engine().write('');
  await settled();
  assert.deepEqual(commands, []);
  assert.match(state().problem, /heard nothing/i);
  listener.openCommand();
  assert.equal(state().problem, null);
});

test('a microphone nobody closes, closes by itself', (t) => {
  const { listener, engine, hardware, wait } = setUp(t);
  listener.openCommand();
  engine().tell({ type: 'opened' });
  engine().tell({ type: 'voice', speaking: true });
  wait(60_000);
  assert.equal(hardware.isOpen, false);
});

test('the shortcut again ends the command there and then, and a click throws it away', async (t) => {
  const { listener, engine, hardware, commands, state } = setUp(t);
  listener.openCommand();
  engine().tell({ type: 'text', text: 'Sì', startedAt: 5 });
  listener.openCommand();
  assert.deepEqual([hardware.isOpen, engine().isClosed], [false, true]);
  engine().write('Sì');
  await settled();
  assert.deepEqual(commands, [{ text: 'Sì', startedAt: 5, by: 'hand' }]);
  listener.openCommand();
  listener.close();
  assert.deepEqual([hardware.isOpen, engine().isCancelled, state().mode, state().problem], [false, true, 'off', null]);
  await settled();
  assert.equal(commands.length, 1);
});

test('a dictation goes to the page that asked for it, piece by piece, and never starts anything', async (t) => {
  const { listener, engine, hardware, commands, state } = setUp(t);
  const { seen, ...handlers } = page();
  const end = listener.openDictation(handlers);
  assert.equal(state().mode, 'dictation');
  engine().tell({ type: 'text', text: 'Axiboard, ferma tutto.', startedAt: 1 });
  assert.deepEqual(seen.texts, ['Axiboard, ferma tutto.']);
  end();
  assert.equal(hardware.isOpen, false);
  engine().tell({ type: 'text', text: 'Subito.', startedAt: 2 });
  assert.deepEqual([seen.texts.length, seen.ends], [2, []], 'the last words are written after the key is up');
  engine().write('Axiboard, ferma tutto. Subito.');
  await settled();
  assert.deepEqual(seen.ends, [null]);
  assert.deepEqual(commands, []);
  end();
  assert.deepEqual(seen.ends, [null]);
});

test('a dictation waits longer than a command for who thinks', (t) => {
  const { listener, engine, hardware, wait } = setUp(t);
  listener.openDictation(page());
  engine().tell({ type: 'opened' });
  engine().tell({ type: 'voice', speaking: true });
  engine().tell({ type: 'voice', speaking: false });
  wait(14_999);
  assert.equal(hardware.isOpen, true);
  wait(1);
  assert.equal(hardware.isOpen, false);
});

test('one that goes on until it is stopped is ended by no silence, only by the user or by the longest time', (t) => {
  for (const [end, isOpen] of [
    [(finish) => finish(), false],
    [(_finish, wait) => wait(10 * 60_000 - 180_000 - 1), true],
    [(_finish, wait) => wait(10 * 60_000 - 180_000), false],
  ]) {
    const { listener, engine, hardware, wait } = setUp(t);
    const finish = listener.openDictation(page(), true);
    engine().tell({ type: 'opened' });
    wait(60_000);
    engine().tell({ type: 'voice', speaking: true });
    engine().tell({ type: 'voice', speaking: false });
    wait(120_000);
    assert.equal(hardware.isOpen, true);
    end(finish, wait);
    assert.equal(hardware.isOpen, isOpen);
    t.mock.timers.reset();
  }
});

test('a second one ends the first, which keeps its words', async (t) => {
  const { listener, streams, hardware, commands, state } = setUp(t);
  const first = page();
  listener.openDictation(first);
  listener.openCommand();
  assert.deepEqual([streams[0].isClosed, streams.length, hardware.isOpen, state().mode], [true, 2, true, 'command']);
  streams[0].tell({ type: 'text', text: 'Ciao', startedAt: 1 });
  streams[0].write('Ciao');
  await settled();
  assert.deepEqual([first.seen.texts, first.seen.ends, state().mode, commands], [['Ciao'], [null], 'command', []]);
});

test('a try shows what is heard, and a click ends it', async (t) => {
  const { listener, engine, state } = setUp(t);
  const { seen, ...handlers } = page();
  listener.openTest(handlers);
  assert.equal(state().mode, 'test');
  engine().tell({ type: 'text', text: 'Prova', startedAt: 1 });
  listener.close();
  engine().write('Prova');
  await settled();
  assert.deepEqual(seen, { texts: ['Prova'], cuts: [], ends: [null] });
});

test('what stops the engine is told to whoever dictates, and shown', async (t) => {
  const { listener, engine, hardware, state } = setUp(t);
  const { seen, ...handlers } = page();
  listener.openDictation(handlers);
  engine().tell({ type: 'failed', code: 'no-model', message: 'No engine is downloaded' });
  engine().refuse(new SpeechError('no-model', 'No engine is downloaded'));
  await settled();
  assert.deepEqual(seen.ends, ['No engine is downloaded']);
  assert.deepEqual([hardware.isOpen, state().mode, state().problem], [false, 'off', 'No engine is downloaded']);
});

test('an engine that stops while it writes the end is told once', async (t) => {
  const { listener, engine, commands, state } = setUp(t);
  const { seen, ...handlers } = page();
  const end = listener.openDictation(handlers);
  end();
  engine().tell({ type: 'failed', code: 'engine-failed', message: 'It stopped' });
  engine().refuse(new SpeechError('engine-failed', 'It stopped'));
  await settled();
  assert.deepEqual([seen.ends, state().problem, commands], [['It stopped'], 'It stopped', []]);
});

test('a microphone that does not open, or is unplugged, is told', async (t) => {
  const { listener, engine, hardware, state } = setUp(t);
  const { seen, ...handlers } = page();
  listener.openDictation(handlers);
  listener.lost('The microphone was unplugged');
  await settled();
  assert.deepEqual([seen.ends, engine().isCancelled, hardware.isOpen, state().problem], [['The microphone was unplugged'], true, false, 'The microphone was unplugged']);
});

test('sentences an engine had no time for are told, and the dictation goes on', (t) => {
  const { listener, engine, hardware, state } = setUp(t);
  listener.openDictation(page());
  engine().tell({ type: 'skipped' });
  assert.match(state().problem, /too slow/);
  assert.equal(hardware.isOpen, true);
});

test('a command that is thrown away while it is written is not carried out, whatever the engine still says', async (t) => {
  const { listener, engine, commands, state } = setUp(t);
  listener.openCommand();
  engine().tell({ type: 'text', text: 'chiudi', startedAt: 1 });
  listener.openCommand();
  assert.equal(state().isWriting, true);
  listener.setAway('locked', true);
  engine().tell({ type: 'text', text: 'tutto', startedAt: 2 });
  engine().tell({ type: 'failed', code: 'engine-failed', message: 'It stopped' });
  engine().write('chiudi tutto');
  await settled();
  assert.deepEqual([commands, state().problem, engine().isCancelled], [[], null, true]);
});

test('a sentence that was said to nobody, and lost, is no problem to show', (t) => {
  const { listener, engine, state } = setUp(t);
  listener.setAlways(true);
  engine().tell({ type: 'opened' });
  engine().tell({ type: 'skipped' });
  assert.deepEqual([state().mode, state().problem], ['always', null]);
});
