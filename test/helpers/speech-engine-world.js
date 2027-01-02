// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What speech-engine.test.js and speech-engine-failures.test.js share.

const srcPaths = require('../../testing/paths');
const assert = require('node:assert/strict');

const { audioOf, fakeDetector, voiceIn } = require('../../testing/speech-fakes');
const { serveEngine } = require(srcPaths.file('src/main/speech/engine-server'));

const FILES = { engine: '/engine.gguf', detector: '/detector.gguf' };
/** A microphone of the tests' own: when it closes, all that was sent before has been heard and written. */
const LAST = 999;
const until = async (ready) => {
  const end = Date.now() + 60_000;
  while (!ready()) {
    assert.ok(Date.now() < end, 'it never came');
    await new Promise((resolve) => {
      setTimeout(resolve, 2);
    });
  }
};

/** An engine that hears `sentences[value]` in a voice of that value. */
function setUp({ sentences = {}, loads = async () => {}, gpu = async () => true, transcribe = null, detector = fakeDetector, most } = {}) {
  const sent = [];
  const asked = [];
  let receive = null;
  let drained = 0;
  const port = {
    postMessage: (message) => {
      if (message.stream !== LAST) sent.push(message);
      else if (message.type === 'closed') drained += 1;
    },
    onMessage: (listener) => {
      receive = listener;
    },
  };
  serveEngine(port, {
    hasGpu: gpu,
    load: async (files) => {
      await loads(files);
      return {
        detector,
        most,
        transcribe: async (samples, request) => {
          asked.push({ samples, ...request });
          return transcribe ? transcribe(samples, request) : (sentences[voiceIn(samples)] ?? '');
        },
      };
    },
  });
  const send = (...messages) => {
    for (const message of messages) receive(message);
  };
  const say = (stream, ...parts) => {
    send({ type: 'audio', stream, samples: audioOf(...parts) });
  };
  const open = (stream, over = {}) => {
    send({ type: 'open', stream, mode: 'dictation', vocabulary: [], ...over });
  };
  const settled = async () => {
    const before = drained;
    open(LAST);
    send({ type: 'close', stream: LAST });
    await until(() => drained > before);
  };
  const told = (type) => sent.filter((message) => message.type === type);
  return { sent, asked, send, say, open, told, settled };
}

module.exports = { FILES, until, setUp };
