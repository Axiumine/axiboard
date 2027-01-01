// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Waits for a condition the code under test reaches on its own time (a file
// watcher's debounce, a child process, a reconnect), instead of a fixed sleep
// that a loaded machine overruns. It resolves when `check()` is true or the
// deadline passes, and never rejects: the test's own assertion that follows
// says what was wrong, with the same message as before.
//
//   await waitUntil(() => sent.length > 0);
//   assert.deepEqual(sent.at(-1), [...]);

/**
 * @param {() => unknown} check
 * @param {{ timeout?: number, interval?: number }} [options]
 * @returns {Promise<boolean>} whether the condition held before the deadline
 */
async function waitUntil(check, { timeout = 60_000, interval = 20 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    if (await check()) return true;
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

module.exports = { waitUntil };
