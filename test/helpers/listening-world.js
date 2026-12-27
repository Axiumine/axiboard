// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What listening.test.js and listening-always.test.js share.

const srcPaths = require('../../testing/paths');

const { Listener } = require(srcPaths.file('src/main/listening/listener'));

const LOUD = Float32Array.from({ length: 160 }, (_, at) => (at % 2 ? 0.5 : -0.5));
const settled = async () => {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
};

/** A listener on a made-up microphone and engine. `engine()` is the last stream opened on it. */
function setUp(t, { now = () => 1000 } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const streams = [];
  const commands = [];
  const states = [];
  const levels = [];
  const hardware = { isOpen: false, opened: 0 };
  const listener = new Listener({
    microphone: {
      open: () => {
        hardware.isOpen = true;
        hardware.opened += 1;
      },
      close: () => {
        hardware.isOpen = false;
      },
    },
    open: ({ mode, onEvent }) => {
      const stream = { mode, tell: onEvent, heard: 0, isCancelled: false, isClosed: false };
      const text = new Promise((resolve, reject) => {
        stream.write = resolve;
        stream.refuse = reject;
      });
      text.catch(() => {});
      streams.push(stream);
      return {
        push: (samples) => {
          stream.heard += samples.length;
        },
        close: () => {
          stream.isClosed = true;
          return text;
        },
        cancel: () => {
          stream.isCancelled = true;
        },
      };
    },
    onCommand: (command) => {
      commands.push(command);
    },
    onState: (state) => {
      states.push(state);
    },
    onLevel: () => {
      levels.push(listener.state.level);
    },
    now,
  });
  return {
    listener,
    streams,
    commands,
    states,
    levels,
    hardware,
    engine: () => streams.at(-1),
    wait: (ms) => {
      t.mock.timers.tick(ms);
    },
    state: () => states.at(-1),
  };
}

/** What happens to a dictation, as the page that asked for it sees it. */
function page() {
  const seen = { texts: [], cuts: [], ends: [] };
  return {
    seen,
    onText: (text) => {
      seen.texts.push(text);
    },
    onCut: (why) => {
      seen.cuts.push(why);
    },
    onEnd: (problem) => {
      seen.ends.push(problem);
    },
  };
}

module.exports = { LOUD, settled, setUp, page };
