// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Audio, a voice detector and an engine made up for the tests of dictation. Silence is 0 and a voice is any other
// number, the same for the whole of a sentence, so that the made-up engine can tell which one it is given.
const { EventEmitter } = require('node:events');

const RATE = 16_000;
const FRAME = 512;

const samplesOf = (ms) => Math.round(ms * RATE / 1000);

/** Audio of [value, ms] parts, one after the other. */
function audioOf(...parts) {
  return Float32Array.from(parts.flatMap(([value, ms]) => Array.from({ length: samplesOf(ms) }, () => value)));
}

/** Finds a voice in every whole frame that is not silent, as the real one does: a part of a frame waits for its rest. */
function fakeDetector() {
  let rest = [];
  return {
    probabilities: async (samples) => {
      const all = [...rest, ...samples];
      const frames = Math.floor(all.length / FRAME);
      rest = all.slice(frames * FRAME);
      return Array.from({ length: frames }, (_, at) => (all.slice(at * FRAME, (at + 1) * FRAME).some((value) => value !== 0) ? 0.9 : 0.1));
    },
  };
}

/** The value of the voice in a piece of audio (the most frequent one that is not silence). */
function voiceIn(samples) {
  const counts = new Map();
  for (const value of samples) if (value !== 0) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/** The engine's process as the app sees it: what it was sent, and `answer` and `exit` to play its part. */
function fakeChild() {
  const child = new EventEmitter();
  child.sent = [];
  child.killed = false;
  child.postMessage = (message) => { child.sent.push(message); };
  child.answer = (message) => { child.emit('message', message); };
  child.exit = (code = 0) => { child.emit('exit', code); };
  child.kill = () => {
    child.killed = true;
    queueMicrotask(() => { child.exit(); });
    return true;
  };
  child.types = () => child.sent.map((message) => message.type);
  return child;
}

module.exports = { RATE, FRAME, audioOf, fakeChild, fakeDetector, samplesOf, voiceIn };
