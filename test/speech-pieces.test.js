// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Cutting what the microphone hears into the pieces an engine is given: only what the voice detector finds a voice in.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { audioOf, fakeDetector, FRAME, samplesOf } = require('../testing/speech-fakes');
const { PieceCutter } = require(srcPaths.file('src/main/speech/pieces'));

/** The pieces cut from `audio`, fed `size` samples at a time, and when a voice was said to begin and end. */
async function cut(audio, { size = 1600, end = true, most } = {}) {
  const pieces = [];
  const voice = [];
  const cutter = new PieceCutter({
    detector: fakeDetector(),
    ...(most && { most }),
    onPiece: (piece) => {
      pieces.push(piece);
    },
    onVoice: (speaking) => {
      voice.push(speaking);
    },
  });
  for (let at = 0; at < audio.length; at += size) await cutter.feed(audio.slice(at, at + size));
  if (end) cutter.end();
  return { pieces, voice };
}

const ms = (samples) => samples / 16;
/** Give or take a frame of the detector at each end. */
const near = (actual, expected, message) => {
  assert.ok(Math.abs(actual - expected) <= 2 * ms(FRAME), `${message}: ${actual} ms, not about ${expected}`);
};

test('silence gives nothing to an engine', async () => {
  const { pieces, voice } = await cut(audioOf([0, 5000]));
  assert.deepEqual(pieces, []);
  assert.deepEqual(voice, []);
});

test('a sentence is given with half a second before it and a little after', async () => {
  const { pieces, voice } = await cut(audioOf([0, 2000], [1, 1000], [0, 2000]), { end: false });
  assert.equal(pieces.length, 1);
  const [{ samples, from, to }] = pieces;
  near(ms(from), 2000, 'the voice begins');
  near(ms(to), 3000, 'the voice ends');
  near(ms(samples.length), 500 + 1000 + 200, 'the piece lasts');
  const quiet = samples.findIndex((value) => value !== 0);
  near(ms(quiet), 500, 'the voice in the piece begins');
  assert.deepEqual(voice, [true, false]);
});

test('the audio of a sentence that began at once has only what there is before it', async () => {
  const { pieces } = await cut(audioOf([1, 1000], [0, 1000]));
  assert.equal(pieces.length, 1);
  near(ms(pieces[0].samples.length), 1200, 'the piece lasts');
});

test('a pause within a sentence does not cut it, and a longer one does', async () => {
  const { pieces } = await cut(audioOf([0, 600], [1, 800], [0, 400], [1, 800], [0, 1000], [2, 800], [0, 1000]));
  assert.equal(pieces.length, 2);
  near(ms(pieces[0].to - pieces[0].from), 2000, 'the first piece speaks for');
  near(ms(pieces[1].to - pieces[1].from), 800, 'the second piece speaks for');
});

test('two pieces never hold the same voice', async () => {
  const { pieces } = await cut(audioOf([0, 600], [1, 800], [0, 650], [2, 800], [0, 1000]));
  assert.equal(pieces.length, 2);
  assert.ok(pieces[0].samples.every((value) => value !== 2));
  assert.ok(pieces[1].samples.every((value) => value !== 1));
});

test('when the user stops the dictation the sentence that is open is given at once', async () => {
  const { pieces, voice } = await cut(audioOf([0, 600], [1, 800]));
  assert.equal(pieces.length, 1);
  near(ms(pieces[0].samples.length), 1300, 'the piece lasts');
  assert.deepEqual(voice, [true, false]);
});

test('a yes and a no are heard, short as they are', async () => {
  const { pieces } = await cut(audioOf([0, 1000], [1, 130], [0, 1000], [2, 224], [0, 1000]));
  assert.deepEqual(
    pieces.map(({ samples }) => Math.max(...samples)),
    [1, 2],
  );
});

test('a click of the keys is not a voice, and nobody is told of one', async () => {
  const { pieces, voice } = await cut(audioOf([0, 600], [1, 60], [0, 1000], [1, 60], [0, 1000]));
  assert.deepEqual(pieces, []);
  assert.deepEqual(voice, []);
});

test('a long speech is cut at the first short pause after half a minute', async () => {
  const { pieces } = await cut(audioOf([0, 600], [1, 26_000], [0, 300], [2, 5000], [0, 1000]));
  assert.equal(pieces.length, 2);
  near(ms(pieces[0].to - pieces[0].from), 26_000, 'the first piece speaks for');
  assert.ok(pieces[1].samples.every((value) => value !== 1));
});

test('a speech without a pause is cut all the same, and nothing of it is lost or said twice', async () => {
  const { pieces } = await cut(audioOf([0, 600], [1, 70_000], [0, 1000]));
  assert.equal(pieces.length, 2);
  const heard = pieces.reduce((sum, piece) => sum + piece.samples.filter((value) => value === 1).length, 0);
  assert.equal(heard, samplesOf(70_000));
});

test('the size of what comes from the microphone changes nothing', async () => {
  const audio = audioOf([0, 700], [1, 900], [0, 900], [2, 300], [0, 900]);
  const [byFrame, bySecond, odd] = await Promise.all([cut(audio, { size: FRAME }), cut(audio, { size: 16_000 }), cut(audio, { size: 777 })]);
  const shape = ({ pieces }) => pieces.map(({ from, to, samples }) => [from, to, samples.length]);
  assert.equal(byFrame.pieces.length, 2);
  assert.deepEqual(shape(bySecond), shape(byFrame));
  assert.deepEqual(shape(odd), shape(byFrame));
});

test('no piece is longer than what the engine takes, and nothing that was said is lost', async () => {
  const most = 15 * 16_000;
  const { pieces } = await cut(audioOf([0, 1000], [1, 40_000], [0, 1000]), { most });
  assert.ok(pieces.length >= 3, String(pieces.length));
  for (const { samples } of pieces) assert.ok(samples.length <= most, `${ms(samples.length)} ms`);
  const voices = pieces.reduce((sum, { samples }) => sum + samples.filter((value) => value === 1).length, 0);
  near(ms(voices), 40_000, 'the voice in the pieces lasts');
});

test('an engine that takes less is given a sentence at a shorter pause, sooner', async () => {
  const audio = audioOf([0, 600], [1, 9000], [0, 350], [2, 800], [0, 1000]);
  assert.equal((await cut(audio)).pieces.length, 1);
  assert.equal((await cut(audio, { most: 15 * 16_000 })).pieces.length, 2);
});
