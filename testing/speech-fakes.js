// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Audio, a voice detector and an engine made up for the tests of dictation. Silence is 0 and a voice is any other
// number, the same for the whole of a sentence, so that the made-up engine can tell which one it is given.
const { EventEmitter } = require('node:events');

const RATE = 16_000;
const FRAME = 512;

/** @param {number} ms */
const samplesOf = (ms) => Math.round((ms * RATE) / 1000);

/**
 * Audio of [value, ms] parts, one after the other.
 * @param {...[value: number, ms: number]} parts
 */
function audioOf(...parts) {
  return Float32Array.from(parts.flatMap(([value, ms]) => Array.from({ length: samplesOf(ms) }, () => value)));
}

/** Finds a voice in every whole frame that is not silent, as the real one does: a part of a frame waits for its rest. */
function fakeDetector() {
  /** @type {number[]} */
  let rest = [];
  return {
    /** @param {Float32Array} samples */
    probabilities: async (samples) => {
      const all = [...rest, ...samples];
      /** @type {number[]} */
      const found = [];
      for (; all.length >= FRAME; all.splice(0, FRAME)) found.push(all.slice(0, FRAME).some((value) => value !== 0) ? 0.9 : 0.1);
      rest = all;
      return found;
    },
    dispose: () => {},
  };
}

/**
 * The value of the voice in a piece of audio (the most frequent one that is not silence).
 * @param {Float32Array} samples
 */
function voiceIn(samples) {
  /** @type {Map<number, number>} */
  const counts = new Map();
  for (const value of samples) if (value !== 0) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/** @typedef {import('../src/main/speech/engine-protocol').ToEngine} ToEngine */

/** The engine's process as the app sees it: what it was sent, and `answer` and `exit` to play its part. */
class FakeChild extends EventEmitter {
  /** @type {ToEngine[]} */
  sent = [];
  killed = false;

  /** @param {ToEngine} message */
  postMessage(message) {
    this.sent.push(message);
  }

  /** @param {unknown} message */
  answer(message) {
    this.emit('message', message);
  }

  exit(code = 0) {
    this.emit('exit', code);
  }

  kill() {
    this.killed = true;
    queueMicrotask(() => {
      this.exit();
    });
    return true;
  }

  types() {
    return this.sent.map((message) => message.type);
  }
}

module.exports = { RATE, FRAME, audioOf, FakeChild, fakeDetector, samplesOf, voiceIn };
