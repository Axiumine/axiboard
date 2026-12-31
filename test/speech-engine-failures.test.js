// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of speech-engine.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');

const { fakeDetector, voiceIn } = require('../testing/speech-fakes');
const { setUp, FILES, until } = require('./helpers/speech-engine-world');

/** Voice detectors that are counted: made, and freed. */
function counted() {
  const seen = { made: 0, freed: 0 };
  const detector = () => {
    seen.made += 1;
    let isFreed = false;
    const { probabilities } = fakeDetector();
    return {
      probabilities: async (samples) => {
        await new Promise((resolve) => {
          setImmediate(resolve);
        });
        assert.equal(isFreed, false, 'the detector was freed while it was at work');
        return probabilities(samples);
      },
      dispose: () => {
        isFreed = true;
        seen.freed += 1;
      },
    };
  };
  return { seen, detector };
}

test('a voice detector that fails ends the dictation too, once', async () => {
  const { send, say, open, told, settled } = setUp({
    detector: () => ({
      probabilities: async () => {
        throw new Error('no detector');
      },
      dispose: () => {},
    }),
  });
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
  const { send, say, open, sent } = setUp({
    loads: async () => {
      throw new Error('not a model');
    },
  });
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [1, 800]);
  send({ type: 'close', stream: 1 });
  await until(() => sent.length > 0);
  assert.deepEqual(sent, [{ type: 'unusable', message: 'not a model' }]);
});

test('a dictation dropped while it was ending does not end', async () => {
  let write = null;
  const { send, say, open, told, settled } = setUp({
    transcribe: () =>
      new Promise((resolve) => {
        write = resolve;
      }),
  });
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
  const { send, say, open, asked, sent, settled } = setUp({
    sentences: { 1: 'annullata', 2: 'questa sì' },
    detector,
    loads: () =>
      new Promise((resolve) => {
        loaded = resolve;
      }),
  });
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
  assert.deepEqual(
    asked.map(({ samples }) => voiceIn(samples)),
    [2],
  );
  assert.deepEqual(
    sent.filter((message) => message.stream === 1),
    [],
  );
  assert.deepEqual([seen.made, seen.freed], [2, 2], 'one for the second dictation, one for the end of the test');
});

test('whatever ends a microphone, its voice detector is freed, and not while it is at work', async () => {
  const { seen, detector } = counted();
  const { send, say, open, told, settled } = setUp({
    detector,
    transcribe: async (samples) => {
      if (voiceIn(samples) === 3) throw new Error('out of memory');
      return 'bene';
    },
  });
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
  const { send, say, open, told, settled } = setUp({
    sentences: { 1: 'eccomi' },
    detector: () => {
      made += 1;
      if (made === 1) throw new Error('no memory for a detector');
      return fakeDetector();
    },
  });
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
  const { send, say, open, told, settled } = setUp({
    transcribe: async (samples) => {
      if (voiceIn(samples) === 1)
        await new Promise((resolve) => {
          go = resolve;
        });
      return `frase ${voiceIn(samples)}`;
    },
  });
  send({ type: 'load', ...FILES });
  open(1);
  for (let sentence = 1; sentence <= 11; sentence += 1) say(1, [sentence, 400], [0, 800]);
  await until(() => told('voice').length === 22);
  assert.deepEqual(told('skipped'), [
    { type: 'skipped', stream: 1 },
    { type: 'skipped', stream: 1 },
  ]);
  go();
  send({ type: 'close', stream: 1 });
  await settled();
  assert.deepEqual(
    told('text').map(({ text }) => text),
    [1, 4, 5, 6, 7, 8, 9, 10, 11].map((sentence) => `frase ${sentence}`),
  );
});

test('more words than anyone says in that time were not said', async () => {
  const { send, say, open, told, settled } = setUp({ sentences: { 1: 'Axiboard, Claude Code, Codex, OpenCode.', 2: 'Sottotitoli creati dalla comunità Amara.org', 3: 'Sì.', 4: 'Claude Code, Codex, OpenCode.' } });
  send({ type: 'load', ...FILES });
  open(1);
  say(1, [1, 200], [0, 800], [2, 300], [0, 800], [3, 200], [0, 800], [4, 1500], [0, 800]);
  await settled();
  assert.deepEqual(
    told('text').map(({ text }) => text),
    ['Sì.', 'Claude Code, Codex, OpenCode.'],
  );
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
  const { send, open, sent, told } = setUp({
    loads: () =>
      new Promise((resolve) => {
        loaded = resolve;
      }),
  });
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

test('TinyASR is loaded with its own files, and a message that lacks one of them is no message', async () => {
  const loaded = [];
  const { send, sent } = setUp({
    loads: async (files) => {
      loaded.push(files);
    },
  });
  const tinyAsr = { program: '/app/tinyasr.wasm', voice: '/voice.gz', languages: '/languages.gz' };
  send({ type: 'load', ...FILES, tinyAsr: { ...tinyAsr, voice: undefined } }, { type: 'load', ...FILES, tinyAsr: { ...tinyAsr, usual: 1 } });
  send({ type: 'load', ...FILES, tinyAsr: { ...tinyAsr, usual: 'it' } });
  await until(() => sent.length > 0);
  assert.deepEqual(
    loaded.map((files) => files.tinyAsr),
    [{ ...tinyAsr, usual: 'it' }],
  );
});
