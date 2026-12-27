// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSessionAlerts, FINISHED_DELAY_MS, WORDS_DELAY_MS } = require(srcPaths.file('session-alerts'));

/** Alerts over a clock and timers the test moves; `real` leaves the timers to the module (setTimeout). */
function harness({ real = false } = {}) {
  const shown = new Map();
  const timers = new Map();
  let clock = 0;
  let nextTimer = 1;
  const deps = {
    emit: () => {},
    titleOf: (id) => `Session ${id}`,
    isLooking: () => false,
    onPhone: () => false,
    show: (alert) => shown.set(alert.sessionId, alert),
    close: (id) => shown.delete(id),
    now: () => clock,
  };
  if (!real) {
    deps.setTimer = (run, delay) => {
      timers.set(nextTimer, { run, at: clock + delay });
      return nextTimer++;
    };
    deps.clearTimer = (id) => timers.delete(id);
  }
  const alerts = createSessionAlerts(deps);
  const send = (channel, ...args) => alerts.eventSink(channel, args);
  const advance = (ms) => {
    clock += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at <= clock) {
        timers.delete(id);
        timer.run();
      }
    }
  };
  return { alerts, send, advance, shown, timers };
}

test('a question with no words says what a question says, and a change with no file says "a file"', () => {
  const h = harness();
  h.send('terminal-notification', 'a', '', 'attention');
  h.send('mcp-open-diff', 'b', 'diff-1', undefined);
  h.send('mcp-open-diff', 'c', 'diff-2', { oldFilePath: '' });
  h.send('mcp-open-diff', 'd', 'diff-3', { oldFilePath: '/work/src/app.ts' });
  h.advance(WORDS_DELAY_MS);
  assert.deepEqual(
    h.alerts.snapshot().map((alert) => [alert.sessionId, alert.body]),
    [
      ['a', 'Needs your input'],
      ['b', 'Wants to change a file'],
      ['c', 'Wants to change a file'],
      ['d', 'Wants to change app.ts'],
    ],
  );
});

test('an alert that waits does not keep the process alive, whichever timer it is given', () => {
  const real = harness({ real: true });
  real.send('terminal-notification', 'r', 'needs you', 'attention');
  real.alerts.read('r');
  assert.equal(real.alerts.snapshot().length, 0);
  const fake = harness();
  fake.send('terminal-notification', 'f', 'needs you', 'attention');
  assert.equal(fake.timers.size, 1);
});

test('a change to review goes when its tab closes, or when every change of its session is closed', () => {
  const h = harness();
  h.send('mcp-open-diff', 'a', 'd1', { oldFilePath: '/work/a.ts' });
  h.send('mcp-open-diff', 'b', 'd2', { oldFilePath: '/work/b.ts' });
  h.advance(WORDS_DELAY_MS);
  const standing = () => h.alerts.snapshot().map((alert) => alert.sessionId);
  h.send('mcp-close-tab', 'a', 'another');
  assert.deepEqual(standing(), ['a', 'b'], 'the tab of another change');
  h.send('mcp-close-tab', 'a', 'd1');
  assert.deepEqual(standing(), ['b']);
  h.send('mcp-close-all-diffs', 'b');
  assert.deepEqual(standing(), []);
});

test('a session that exited, whose finished alert stands, can finish again', () => {
  const h = harness();
  h.send('cli-busy-state', 'a', true);
  h.send('cli-busy-state', 'a', false);
  h.advance(FINISHED_DELAY_MS);
  h.send('process-exited', 'a', 0);
  h.send('terminal-notification', 'a', 'Claude is waiting for your input', 'idle');
  assert.equal(h.timers.size, 1);
  h.advance(FINISHED_DELAY_MS);
  assert.deepEqual(
    h.alerts.snapshot().map((alert) => alert.sessionId),
    ['a'],
  );
});

test('an exit or a new id of a session nobody knows changes nothing', () => {
  const h = harness();
  h.send('process-exited', 'ghost', 0);
  h.send('session-detected', 'ghost', 'real');
  assert.equal(h.alerts.snapshot().length, 0);
});

test('a session keeps its id when the new one is not a different, non-empty id', () => {
  const h = harness();
  h.send('cli-busy-state', 'a', true);
  h.send('cli-busy-state', 'a', false);
  h.advance(FINISHED_DELAY_MS);
  for (const newId of [undefined, 42, '', 'a']) h.send('session-detected', 'a', newId);
  assert.deepEqual([...h.shown.keys()], ['a']);
  assert.deepEqual(
    h.alerts.snapshot().map((alert) => alert.sessionId),
    ['a'],
  );
});
