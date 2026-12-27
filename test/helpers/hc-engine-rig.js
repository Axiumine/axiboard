// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/hc-engine*.test.js share, over the fake core of testing/hc-fake-core.js.

const quiet = { info() {}, warn() {}, error() {}, debug() {} };

/**
 * A start that fails once its connection is open leaves the engine reconnecting
 * (dial keeps the wire before hello): its retries, on real timers, would go on
 * for 23 s and land in a later test that mocks setTimeout, which would fire
 * them as its own. The test holds them, so they never fire anywhere.
 */
const RECONNECT_DELAYS = new Set([500, 1000, 2000, 5000, 10000]);

function holdReconnects(t) {
  const realSetTimeout = globalThis.setTimeout;
  const held = [];
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => {
    if (RECONNECT_DELAYS.has(ms)) {
      held.push(fn);
      return fn;
    }
    return realSetTimeout(fn, ms, ...args);
  });
  return held;
}

// --- Answers with unusual text ---
//
// Whatever an answer holds, its call ends, and nothing else does: a call that
// waits forever at the start would keep every session from opening.

const HASH = 'a1b2'.repeat(16);

module.exports = { quiet, holdReconnects, HASH };
