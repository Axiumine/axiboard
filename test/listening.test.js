// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One microphone and those who use it: a command, a dictation, a try, and the wait for the app's name.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { Listener } = require(srcPaths.file('src/main/listening/listener'));
const { SpeechError } = require(srcPaths.file('src/main/speech/microphone'));

const LOUD = Float32Array.from({ length: 160 }, (_, at) => (at % 2 ? 0.5 : -0.5));
const settled = async () => { for (let turn = 0; turn < 5; turn += 1) await Promise.resolve(); };

/** A listener on a made-up microphone and engine. `engine()` is the last stream opened on it. */
function setUp(t, { now = () => 1000 } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const streams = [];
  const commands = [];
  const states = [];
  const levels = [];
  const hardware = { isOpen: false, opened: 0 };
  const listener = new Listener({
    microphone: { open: () => { hardware.isOpen = true; hardware.opened += 1; }, close: () => { hardware.isOpen = false; } },
    open: ({ mode, onEvent }) => {
      const stream = { mode, tell: onEvent, heard: 0, isCancelled: false, isClosed: false };
      const text = new Promise((resolve, reject) => { stream.write = resolve; stream.refuse = reject; });
      text.catch(() => {});
      streams.push(stream);
      return {
        push: (samples) => { stream.heard += samples.length; },
        close: () => { stream.isClosed = true; return text; },
        cancel: () => { stream.isCancelled = true; },
      };
    },
    onCommand: (command) => { commands.push(command); },
    onState: (state) => { states.push(state); },
    onLevel: () => { levels.push(listener.state.level); },
    now,
  });
  return { listener, streams, commands, states, levels, hardware, engine: () => streams.at(-1), wait: (ms) => { t.mock.timers.tick(ms); }, state: () => states.at(-1) };
}

/** What happens to a dictation, as the page that asked for it sees it. */
function page() {
  const seen = { texts: [], cuts: [], ends: [] };
  return { seen, onText: (text) => { seen.texts.push(text); }, onCut: (why) => { seen.cuts.push(why); }, onEnd: (problem) => { seen.ends.push(problem); } };
}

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

test('always listening: only what follows the name goes on, and nothing else leaves the listener', (t) => {
  const { listener, engine, hardware, commands, states, state } = setUp(t);
  listener.setAlways(true);
  assert.deepEqual([hardware.isOpen, engine().mode, state().mode], [true, 'calls', 'always']);
  engine().tell({ type: 'opened' });
  listener.heard(LOUD);
  engine().tell({ type: 'voice', speaking: true });
  engine().tell({ type: 'called', text: 'apri il terminale', startedAt: 42 });
  engine().tell({ type: 'called', text: '', startedAt: 50 });
  assert.equal(state().isCalled, true, 'the name alone: it waits for the rest');
  engine().tell({ type: 'text', text: 'chiudi la scheda', startedAt: 60 });
  assert.equal(state().isCalled, false);
  assert.deepEqual(commands, [{ text: 'apri il terminale', startedAt: 42, by: 'name' }, { text: 'chiudi la scheda', startedAt: 60, by: 'name' }]);
  assert.doesNotMatch(JSON.stringify(states), /terminale|scheda/);
  listener.setAlways(true);
  assert.equal(hardware.opened, 1);
  listener.setAlways(false);
  assert.deepEqual([hardware.isOpen, engine().isCancelled, state().mode], [false, true, 'off']);
});

test('the name alone is waited for no longer than the engine waits', (t) => {
  const { listener, engine, wait, state } = setUp(t);
  listener.setAlways(true);
  engine().tell({ type: 'called', text: '', startedAt: 50 });
  wait(8000);
  assert.equal(state().isCalled, false);
});

test('while a command or a dictation is open nobody waits for the name, and then it is waited for again', async (t) => {
  const { listener, streams, hardware, commands, state } = setUp(t);
  listener.setAlways(true);
  listener.openDictation(page());
  assert.deepEqual([streams[0].isCancelled, streams[1].mode, hardware.opened], [true, 'dictation', 1]);
  streams[0].tell({ type: 'called', text: 'troppo tardi', startedAt: 1 });
  listener.close();
  assert.deepEqual([streams.length, streams[2].mode, hardware.isOpen, state().mode, state().isWriting], [3, 'calls', true, 'always', true]);
  streams[1].write('');
  await settled();
  assert.deepEqual([state().mode, state().isWriting, commands], ['always', false, []]);
});

test('an engine that falls is opened again, later and later, and says why it is not listening', (t) => {
  const { listener, streams, engine, hardware, wait, state } = setUp(t);
  listener.setAlways(true);
  for (const after of [1000, 2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000]) {
    engine().tell({ type: 'failed', code: 'engine-failed', message: 'It stopped' });
    assert.deepEqual([state().mode, state().problem, hardware.isOpen], ['always', 'It stopped', false]);
    const before = streams.length;
    wait(after - 1);
    assert.equal(streams.length, before);
    wait(1);
    assert.deepEqual([streams.length, hardware.isOpen], [before + 1, true]);
  }
  engine().tell({ type: 'opened' });
  assert.equal(state().problem, null);
  engine().tell({ type: 'failed', code: 'engine-failed', message: 'It stopped' });
  wait(1000);
  assert.equal(hardware.isOpen, true, 'one that had worked is opened at once again');
});

test('a microphone that comes back, or another engine, is taken without waiting', (t) => {
  const { listener, streams, engine, hardware } = setUp(t);
  listener.setAlways(true);
  listener.lost('No microphone');
  assert.equal(hardware.isOpen, false);
  listener.refresh();
  assert.deepEqual([streams.length, hardware.isOpen], [2, true]);
  engine().tell({ type: 'opened' });
  listener.refresh();
  assert.deepEqual([streams.length, streams[1].isCancelled, hardware.isOpen], [3, true, true], 'the other engine from here on');
  listener.setAlways(false);
  listener.refresh();
  assert.equal(streams.length, 3);
});

test('a refresh leaves a command that is open alone', (t) => {
  const { listener, streams } = setUp(t);
  listener.openCommand();
  listener.refresh();
  assert.deepEqual([streams.length, streams[0].isCancelled], [1, false]);
});

test('a locked screen or a computer asleep closes the microphone, and it opens again when both are over', (t) => {
  const { listener, streams, hardware, wait } = setUp(t);
  listener.setAlways(true);
  listener.openCommand();
  listener.setAway('locked', true);
  listener.setAway('asleep', true);
  assert.deepEqual([hardware.isOpen, streams[1].isCancelled], [false, true]);
  wait(120_000);
  assert.equal(hardware.isOpen, false);
  listener.setAway('asleep', false);
  assert.equal(hardware.isOpen, false);
  listener.setAway('locked', false);
  assert.deepEqual([hardware.isOpen, streams.at(-1).mode], [true, 'calls']);
});

test('a dictation that the lock or the sleep cuts short closes the microphone at once, and still gives its last words, why it ended and its end', async (t) => {
  for (const [away, why] of [['locked', 'The screen was locked, and the dictation ended.'], ['asleep', 'The computer went to sleep, and the dictation ended.']]) {
    const { listener, engine, hardware, state } = setUp(t);
    const { seen, ...handlers } = page();
    const finish = listener.openDictation(handlers);
    engine().tell({ type: 'text', text: 'Prima', startedAt: 1 });
    listener.setAway(away, true);
    assert.deepEqual([hardware.isOpen, engine().isClosed, engine().isCancelled], [false, true, false]);
    assert.deepEqual(seen, { texts: ['Prima'], cuts: [why], ends: [] }, 'whoever dictates knows it before the words that come late');
    engine().tell({ type: 'text', text: 'dopo', startedAt: 2 });
    engine().write('Prima dopo');
    await settled();
    assert.deepEqual(seen, { texts: ['Prima', 'dopo'], cuts: [why], ends: [why] });
    finish();
    listener.setAway(away, false);
    assert.deepEqual([state().mode, hardware.isOpen, seen.ends.length], ['off', false, 1]);
    t.mock.timers.reset();
  }
});

test('a dictation that was over when the screen was locked ends as it would have', async (t) => {
  const { listener, engine } = setUp(t);
  const { seen, ...handlers } = page();
  listener.openDictation(handlers)();
  listener.setAway('locked', true);
  engine().tell({ type: 'text', text: 'Fine', startedAt: 1 });
  engine().write('Fine');
  await settled();
  assert.deepEqual(seen, { texts: ['Fine'], cuts: [], ends: [null] });
});

test('who opens the microphone is there, whatever the system said', (t) => {
  const { listener, hardware } = setUp(t);
  listener.setAway('locked', true);
  listener.setAlways(true);
  assert.equal(hardware.isOpen, false);
  listener.openCommand();
  assert.equal(hardware.isOpen, true);
});

test('the level is told ten times a second at most, from 0 to 1, apart from the state, and is 0 when nothing is open', (t) => {
  let at = 1000;
  const { listener, states, levels, state } = setUp(t, { now: () => at });
  listener.openCommand();
  const before = states.length;
  for (let chunk = 0; chunk < 100; chunk += 1) { listener.heard(LOUD); at += 10; }
  assert.deepEqual([states.length - before, state().isHearing], [1, true], 'that it hears is told once');
  assert.ok(levels.length >= 8 && levels.length <= 10, String(levels.length));
  assert.ok(levels.every((level) => level > 0.5 && level <= 1), String(levels));
  listener.heard(new Float32Array(0));
  listener.close();
  assert.equal(state().level, 0);
});

test('whether always listening is on is told whoever has the microphone: a click on its sign turns that off too', (t) => {
  const { listener, state } = setUp(t);
  listener.openCommand();
  assert.equal(state().isAlwaysOn, false);
  listener.setAlways(true);
  assert.deepEqual([state().mode, state().isAlwaysOn], ['command', true]);
});

test('a microphone whose sign is out of sight closes: a command is thrown away, a dictation says why, and the wait for the name begins again after', async (t) => {
  const { listener, engine, hardware, commands } = setUp(t);
  listener.setAlways(true);
  listener.openCommand();
  engine().tell({ type: 'text', text: 'Apri', startedAt: 1 });
  listener.setAway('unseen', true);
  assert.deepEqual([hardware.isOpen, engine().isCancelled, commands], [false, true, []]);
  const { seen, ...handlers } = page();
  listener.openDictation(handlers);
  listener.setAway('unseen', true);
  assert.deepEqual([hardware.isOpen, seen.cuts], [false, ['The sign of the microphone was out of sight, and the dictation ended.']]);
  engine().write('');
  await settled();
  assert.equal(hardware.isOpen, false);
  listener.setAway('unseen', false);
  assert.equal(hardware.isOpen, true);
});

test('at the end of the app all is closed', (t) => {
  const { listener, streams, hardware, wait } = setUp(t);
  listener.setAlways(true);
  listener.dispose();
  wait(120_000);
  assert.deepEqual([hardware.isOpen, streams.length, streams[0].isCancelled], [false, 1, true]);
});

test('why it cannot be opened is shown, and goes when it is', (t) => {
  const { listener, state, hardware } = setUp(t);
  listener.refuse('Download an engine first');
  assert.deepEqual([state().mode, state().problem, hardware.isOpen], ['off', 'Download an engine first', false]);
  listener.openCommand();
  assert.equal(state().problem, null);
});

test('another microphone changes nothing for one that is heard', (t) => {
  const { listener, streams } = setUp(t);
  listener.setAlways(true);
  listener.retry();
  assert.equal(streams.length, 1);
  listener.lost('No microphone');
  listener.retry();
  assert.equal(streams.length, 2);
});
