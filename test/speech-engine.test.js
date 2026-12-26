// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The engine's own process, from the messages it is sent to the ones it answers, with a made-up library.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { audioOf, fakeDetector, FRAME, voiceIn } = require('../testing/speech-fakes');

/** The frame of the detector that a voice beginning at `ms` is found in. */
const sampleAt = (ms) => Math.floor(ms * 16 / FRAME) * FRAME;
const { serveEngine } = require(srcPaths.file('src/main/speech/engine-server'));

const FILES = { engine: '/engine.gguf', detector: '/detector.gguf' };
/** A microphone of the tests' own: when it closes, all that was sent before has been heard and written. */
const LAST = 999;
const until = async (ready) => {
  const end = Date.now() + 5000;
  while (!ready()) {
    assert.ok(Date.now() < end, 'it never came');
    await new Promise((resolve) => { setTimeout(resolve, 2); });
  }
};

/** Voice detectors that are counted: made, and freed. */
function counted() {
  const seen = { made: 0, freed: 0 };
  const detector = () => {
    seen.made += 1;
    let isFreed = false;
    const { probabilities } = fakeDetector();
    return {
      probabilities: async (samples) => {
        await new Promise((resolve) => { setImmediate(resolve); });
        assert.equal(isFreed, false, 'the detector was freed while it was at work');
        return probabilities(samples);
      },
      dispose: () => { isFreed = true; seen.freed += 1; },
    };
  };
  return { seen, detector };
}

/** An engine that hears `sentences[value]` in a voice of that value. */
function setUp({ sentences = {}, loads = async () => {}, gpu = async () => true, transcribe = null, detector = fakeDetector, most } = {}) {
  const sent = [];
  const asked = [];
  let receive = null;
  let drained = 0;
  const port = { postMessage: (message) => { if (message.stream !== LAST) sent.push(message); else if (message.type === 'closed') drained += 1; }, onMessage: (listener) => { receive = listener; } };
  serveEngine(port, {
    hasGpu: gpu,
    load: async (files) => {
      await loads(files);
      return {
        detector, most,
        transcribe: async (samples, request) => { asked.push({ samples, ...request }); return transcribe ? transcribe(samples, request) : sentences[voiceIn(samples)] ?? ''; },
      };
    },
  });
  const send = (...messages) => { for (const message of messages) receive(message); };
  const say = (stream, ...parts) => { send({ type: 'audio', stream, samples: audioOf(...parts) }); };
  const open = (stream, over = {}) => { send({ type: 'open', stream, mode: 'dictation', vocabulary: [], ...over }); };
  const settled = async () => {
    const before = drained;
    open(LAST);
    send({ type: 'close', stream: LAST });
    await until(() => drained > before);
  };
  const told = (type) => sent.filter((message) => message.type === type);
  return { sent, asked, send, say, open, told, settled };
}

test('it says whether there is a graphics card, without loading a model', async () => {
  const { send, sent } = setUp();
  send({ type: 'probe' });
  await until(() => sent.length > 0);
  assert.deepEqual(sent, [{ type: 'probed', gpu: true }]);
});

test('a computer where the library does not open says so', async () => {
  const { send, sent } = setUp({ gpu: async () => { throw new Error('MSVCP140.dll was not found'); } });
  send({ type: 'probe' });
  await until(() => sent.length > 0);
  assert.deepEqual(sent, [{ type: 'unusable', message: 'MSVCP140.dll was not found' }]);
});

test('each sentence is told as it ends, and all of them when the dictation does', async () => {
  const { send, say, open, sent, settled } = setUp({ sentences: { 1: 'Apri una sessione', 2: 'e leggi il piano' } });
  send({ type: 'load', ...FILES });
  open(7);
  say(7, [0, 600], [1, 800], [0, 800]);
  say(7, [2, 800]);
  send({ type: 'close', stream: 7 });
  await settled();
  assert.deepEqual(sent, [
    { type: 'loaded' },
    { type: 'opened', stream: 7 },
    { type: 'voice', stream: 7, speaking: true },
    { type: 'voice', stream: 7, speaking: false },
    { type: 'text', stream: 7, text: 'Apri una sessione', from: sampleAt(600) },
    { type: 'voice', stream: 7, speaking: true },
    { type: 'voice', stream: 7, speaking: false },
    { type: 'text', stream: 7, text: 'e leggi il piano', from: sampleAt(2200) },
    { type: 'closed', stream: 7, text: 'Apri una sessione e leggi il piano' },
  ]);
});

test('what is said while the models load is not lost', async () => {
  let loaded = null;
  const { send, say, open, told, sent, settled } = setUp({ sentences: { 1: 'Eccomi' }, loads: () => new Promise((resolve) => { loaded = resolve; }) });
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [0, 100], [1, 800]);
  send({ type: 'close', stream: 1 });
  await until(() => loaded);
  assert.deepEqual(sent, []);
  loaded();
  await settled();
  assert.deepEqual(told('closed'), [{ type: 'closed', stream: 1, text: 'Eccomi' }]);
});

test('the engine is given the language and the words of its own dictation', async () => {
  const { send, say, open, asked, settled } = setUp({ sentences: { 1: 'Ciao' } });
  send({ type: 'load', ...FILES });
  open(1, { language: 'it', vocabulary: ['Codex'] });
  say(1, [1, 800], [0, 800]);
  await settled();
  assert.equal(asked[0].language, 'it');
  assert.deepEqual(asked[0].vocabulary, ['Codex']);
});

test('silence is never given to the engine, and an empty dictation ends with no text', async () => {
  const { send, say, open, asked, told, settled } = setUp();
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [0, 3000]);
  send({ type: 'close', stream: 1 });
  await settled();
  assert.deepEqual(asked, []);
  assert.deepEqual(told('closed'), [{ type: 'closed', stream: 1, text: '' }]);
});

test('an engine that recites its words, or writes nothing, said nothing', async () => {
  const vocabulary = ['Axiboard', 'Claude Code', 'Codex', 'OpenCode', 'GitHub', 'Git'];
  const { send, say, open, told, settled } = setUp({ sentences: { 1: 'Axiboard, Claude Code, Codex, OpenCode, GitHub, Git', 2: '' } });
  send({ type: 'load', ...FILES });
  open(1, { vocabulary });
  say(1, [1, 2000], [0, 800], [2, 800], [0, 800]);
  send({ type: 'close', stream: 1 });
  await settled();
  assert.deepEqual(told('text'), []);
  assert.deepEqual(told('closed'), [{ type: 'closed', stream: 1, text: '' }]);
});

test('always listening, only what begins with the app\'s name leaves the process', async () => {
  const { send, say, open, sent, told, settled } = setUp({ sentences: { 1: 'Domani vado al mare', 2: 'Axiboard, apri una sessione', 3: 'e porto il cane' } });
  send({ type: 'load', ...FILES });
  open(1, { mode: 'calls' });
  say(1, [1, 800], [0, 800], [2, 800], [0, 800], [3, 800], [0, 800]);
  await settled();
  assert.deepEqual(told('called'), [{ type: 'called', stream: 1, text: 'apri una sessione', from: sampleAt(1600) }]);
  assert.deepEqual(told('text'), []);
  assert.doesNotMatch(JSON.stringify(sent), /mare|cane/);
});

test('called by its name alone, the app takes what is said next, once and only if it comes soon', async () => {
  const sentences = { 1: 'Axiboard', 2: 'fermati', 3: 'non dico a te' };
  const soon = setUp({ sentences });
  soon.send({ type: 'load', ...FILES });
  soon.open(1, { mode: 'calls' });
  soon.say(1, [1, 800], [0, 5000], [2, 800], [0, 800], [3, 800], [0, 800]);
  await soon.settled();
  assert.deepEqual(soon.told('called'), [{ type: 'called', stream: 1, text: '', from: 0 }]);
  assert.deepEqual(soon.told('text'), [{ type: 'text', stream: 1, text: 'fermati', from: sampleAt(5800) }]);

  const late = setUp({ sentences });
  late.send({ type: 'load', ...FILES });
  late.open(1, { mode: 'calls' });
  late.say(1, [1, 800], [0, 9000], [2, 800], [0, 800]);
  await late.settled();
  assert.deepEqual(late.told('text'), []);
});

test('while all is wanted every sentence goes on, says whether the app was called by its name, and none is kept', async () => {
  const { send, say, open, told, settled } = setUp({ sentences: { 1: 'aspetta', 2: 'Axiboard, riprendi', 3: 'stop' } });
  send({ type: 'load', ...FILES });
  open(1, { mode: 'all' });
  say(1, [1, 800], [0, 800], [2, 800], [0, 9000], [3, 800], [0, 800]);
  await settled();
  assert.deepEqual(told('text').map(({ text }) => text), ['aspetta', 'stop']);
  assert.deepEqual(told('called').map(({ text }) => text), ['riprendi']);
  send({ type: 'close', stream: 1 });
  await settled();
  assert.deepEqual(told('closed'), [{ type: 'closed', stream: 1, text: '' }]);
});

test('two microphones at once are transcribed one piece at a time', async () => {
  let running = 0;
  let most = 0;
  const { send, say, open, told, settled } = setUp({
    transcribe: async (samples) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => { setTimeout(resolve, 5); });
      running -= 1;
      return `voce ${voiceIn(samples)}`;
    },
  });
  send({ type: 'load', ...FILES });
  open(1);
  open(2);
  say(1, [1, 800]);
  say(2, [2, 800]);
  send({ type: 'close', stream: 1 }, { type: 'close', stream: 2 });
  await settled();
  assert.equal(most, 1);
  assert.deepEqual(told('closed').map((message) => message.text).toSorted(), ['voce 1', 'voce 2']);
});

test('a dictation that is dropped says nothing more, and frees the engine', async () => {
  let aborted = false;
  const { send, say, open, told, settled } = setUp({
    transcribe: (samples, { signal }) => new Promise((resolve, reject) => {
      if (voiceIn(samples) === 2) resolve('un altro');
      signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); });
    }),
  });
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [1, 800], [0, 800], [2, 800], [0, 800]);
  await until(() => told('voice').length === 4);
  send({ type: 'drop', stream: 1 });
  open(2);
  say(2, [2, 800]);
  send({ type: 'close', stream: 2 });
  await settled();
  assert.equal(aborted, true);
  assert.deepEqual(told('text').map((message) => message.stream), [2]);
  assert.deepEqual(told('failed'), []);
  assert.deepEqual(told('closed'), [{ type: 'closed', stream: 2, text: 'un altro' }]);
});

test('an engine that fails ends its dictation with the reason, and goes on with the others', async () => {
  const { send, say, open, told, settled } = setUp({ transcribe: async (samples) => {
    if (voiceIn(samples) === 1) throw new Error('out of memory');
    return 'bene';
  } });
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [1, 800], [0, 800], [1, 800]);
  send({ type: 'close', stream: 1 });
  open(2);
  say(2, [2, 800]);
  send({ type: 'close', stream: 2 });
  await settled();
  assert.deepEqual(told('failed'), [{ type: 'failed', stream: 1, message: 'out of memory' }]);
  assert.deepEqual(told('closed'), [{ type: 'closed', stream: 2, text: 'bene' }]);
});

test('a voice detector that fails ends the dictation too, once', async () => {
  const { send, say, open, told, settled } = setUp({ detector: () => ({ probabilities: async () => { throw new Error('no detector'); }, dispose: () => {} }) });
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [1, 800]);
  say(1, [1, 800]);
  send({ type: 'close', stream: 1 });
  await settled();
  assert.deepEqual(told('failed'), [{ type: 'failed', stream: 1, message: 'no detector' }]);
  assert.deepEqual(told('closed'), []);
});

test('models that do not load make the engine unusable', async () => {
  const { send, say, open, sent } = setUp({ loads: async () => { throw new Error('not a model'); } });
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [1, 800]);
  send({ type: 'close', stream: 1 });
  await until(() => sent.length > 0);
  assert.deepEqual(sent, [{ type: 'unusable', message: 'not a model' }]);
});

test('a dictation dropped while it was ending does not end', async () => {
  let write = null;
  const { send, say, open, told, settled } = setUp({ transcribe: () => new Promise((resolve) => { write = resolve; }) });
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [1, 800]);
  send({ type: 'close', stream: 1 });
  await until(() => write);
  send({ type: 'drop', stream: 1 });
  write('troppo tardi');
  await settled();
  assert.deepEqual([...told('text'), ...told('closed')], []);
});

test('a dictation dropped while the models load is never heard, and the next one is', async () => {
  let loaded = null;
  const { seen, detector } = counted();
  const { send, say, open, asked, sent, settled } = setUp({ sentences: { 1: 'annullata', 2: 'questa sì' }, detector, loads: () => new Promise((resolve) => { loaded = resolve; }) });
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [1, 800], [0, 800]);
  send({ type: 'drop', stream: 1 });
  open(2);
  say(2, [2, 800]);
  send({ type: 'close', stream: 2 });
  await until(() => loaded);
  loaded();
  await settled();
  assert.deepEqual(asked.map(({ samples }) => voiceIn(samples)), [2]);
  assert.deepEqual(sent.filter((message) => message.stream === 1), []);
  assert.deepEqual([seen.made, seen.freed], [2, 2], 'one for the second dictation, one for the end of the test');
});

test('whatever ends a microphone, its voice detector is freed, and not while it is at work', async () => {
  const { seen, detector } = counted();
  const { send, say, open, told, settled } = setUp({ detector, transcribe: async (samples) => {
    if (voiceIn(samples) === 3) throw new Error('out of memory');
    return 'bene';
  } });
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [1, 800], [0, 800]);
  send({ type: 'close', stream: 1 });
  open(2, { mode: 'calls' });
  say(2, [1, 800], [0, 800]);
  say(2, [1, 800], [0, 800]);
  await until(() => told('voice').some(({ stream }) => stream === 2));
  send({ type: 'drop', stream: 2 });
  open(3);
  say(3, [3, 800], [0, 800]);
  await settled();
  // The one that failed had not been closed.
  send({ type: 'close', stream: 3 });
  await settled();
  assert.deepEqual(seen, { made: 5, freed: 5 });
});

test('a microphone that cannot be opened says so, and those after it work', async () => {
  let made = 0;
  const { send, say, open, told, settled } = setUp({ sentences: { 1: 'eccomi' }, detector: () => {
    made += 1;
    if (made === 1) throw new Error('no memory for a detector');
    return fakeDetector();
  } });
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [1, 800]);
  open(2);
  say(2, [1, 800]);
  send({ type: 'close', stream: 2 });
  await settled();
  assert.deepEqual(told('failed'), [{ type: 'failed', stream: 1, message: 'no memory for a detector' }]);
  assert.deepEqual(told('closed'), [{ type: 'closed', stream: 2, text: 'eccomi' }]);
});

test('an engine slower than the voice skips the oldest sentences that wait, and says so', async () => {
  let go = null;
  const { send, say, open, told, settled } = setUp({ transcribe: async (samples) => {
    if (voiceIn(samples) === 1) await new Promise((resolve) => { go = resolve; });
    return `frase ${voiceIn(samples)}`;
  } });
  send({ type: 'load', ...FILES });
  open(1);
  for (let sentence = 1; sentence <= 11; sentence += 1) say(1, [sentence, 400], [0, 800]);
  await until(() => told('voice').length === 22);
  assert.deepEqual(told('skipped'), [{ type: 'skipped', stream: 1 }, { type: 'skipped', stream: 1 }]);
  go();
  send({ type: 'close', stream: 1 });
  await settled();
  assert.deepEqual(told('text').map(({ text }) => text), [1, 4, 5, 6, 7, 8, 9, 10, 11].map((sentence) => `frase ${sentence}`));
});

test('more words than anyone says in that time were not said', async () => {
  const { send, say, open, told, settled } = setUp({ sentences: { 1: 'Axiboard, Claude Code, Codex, OpenCode.', 2: 'Sottotitoli creati dalla comunità Amara.org', 3: 'Sì.', 4: 'Claude Code, Codex, OpenCode.' } });
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [1, 200], [0, 800], [2, 300], [0, 800], [3, 200], [0, 800], [4, 1500], [0, 800]);
  await settled();
  assert.deepEqual(told('text').map(({ text }) => text), ['Sì.', 'Claude Code, Codex, OpenCode.']);
});

test('messages for a microphone that is not open, and what is not a message, are left alone', async () => {
  const { send, say, sent, settled } = setUp();
  send({ type: 'load', ...FILES });
  say(9, [1, 800]);
  send({ type: 'close', stream: 9 }, { type: 'drop', stream: 9 }, { type: 'open', stream: 'x' }, { type: 'audio', stream: 1, samples: [0] }, { type: 'gone' }, null);
  await settled();
  assert.deepEqual(sent, [{ type: 'loaded' }]);
});

test('a microphone is told when the models are loaded and it is heard', async () => {
  let loaded = null;
  const { send, open, sent, told } = setUp({ loads: () => new Promise((resolve) => { loaded = resolve; }) });
  send({ type: 'load', ...FILES });
  open(1);
  await until(() => loaded);
  assert.deepEqual(sent, []);
  loaded();
  await until(() => told('opened').length > 0);
  assert.deepEqual(told('opened'), [{ type: 'opened', stream: 1 }]);
});

test('an engine that takes short pieces is given no longer ones', async () => {
  const { send, say, open, asked, settled } = setUp({ sentences: { 1: 'a lungo' }, most: 5 * 16_000 });
  send({ type: 'load', ...FILES, program: '/app/axiboard-speech' });
  open(1);
  say(1, [0, 600], [1, 12_000], [0, 1000]);
  await settled();
  assert.ok(asked.length >= 3, String(asked.length));
  assert.ok(asked.every(({ samples }) => samples.length <= 5 * 16_000));
});
