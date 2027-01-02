// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// codex-quota.ts: the usage window of a Codex stage: read from the ChatGPT account through the same gate as Claude Code's, and
// not read at all with an API key.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createCodexQuotaGate } = require(srcPaths.file('src/main/factory/codex-quota'));

const SETTINGS = { quotaPausePercent: 80, runWithoutQuota: false };
const NOW = Date.UTC(2026, 11, 18, 10, 0, 0);
const window = (percent, seconds, extra = {}) => ({ used_percent: percent, limit_window_seconds: seconds, ...extra });
const HOURS5 = 5 * 3600;
const WEEK = 7 * 86_400;

/** A gate over scripted answers of Codex. */
function setup({ answers = [], mode = 'chatgpt', settings = SETTINGS, stored } = {}) {
  const calls = { fetch: 0 };
  const clock = { t: NOW };
  const gate = createCodexQuotaGate({
    fetchUsage: async () => {
      const answer = answers[calls.fetch];
      calls.fetch += 1;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    authMode: () => mode,
    settings: () => settings,
    now: () => clock.t,
    ...(stored === undefined ? {} : { stored }),
  });
  return { gate, calls, clock };
}

test('a ChatGPT account with both windows: the short one is the session, the long one the week, and the reset is an ISO time', async () => {
  const resets = new Date(NOW + 3600_000).toISOString();
  const { gate } = setup({ answers: [{ rate_limit: { primary_window: window(30, HOURS5, { reset_at: resets }), secondary_window: window(10, WEEK, { reset_after_seconds: 5 }) } }] });
  assert.deepEqual(await gate.check('p'), { sessionPercent: 30, weekPercent: 10, resetsAt: resets, pausedBy: null });
});

test('an account with only the week (a plan with no 5-hour window) reads the week', async () => {
  const { gate } = setup({ answers: [{ rate_limit: { primary_window: window(96, WEEK, { reset_at: Math.floor(NOW / 1000) + 600 }), secondary_window: null } }] });
  assert.deepEqual(await gate.check('p'), { sessionPercent: null, weekPercent: 96, resetsAt: new Date(NOW + 600_000).toISOString(), pausedBy: 'quota' });
});

test('the session at the pause percent pauses by quota, and a reset in milliseconds or seconds is understood', async () => {
  const ms = setup({ answers: [{ rate_limit: { primary_window: window(85, HOURS5, { reset_at: NOW + 1000 }) } }] });
  assert.deepEqual(await ms.gate.check('p'), { sessionPercent: 85, weekPercent: null, resetsAt: new Date(NOW + 1000).toISOString(), pausedBy: 'quota' });
  const none = setup({ answers: [{ rate_limit: { primary_window: window(10, HOURS5, { reset_at: 'later' }) } }] });
  assert.equal((await none.gate.check('p')).resetsAt, null);
  const plain = setup({ answers: [{ rate_limit: { primary_window: window(10, HOURS5) } }] });
  assert.equal((await plain.gate.check('p')).resetsAt, null);
});

test('a limit that is reached counts every window as full, even when no window is named', async () => {
  const reached = setup({ answers: [{ rate_limit: { limit_reached: true, primary_window: window(40, HOURS5), secondary_window: window(5, WEEK) } }] });
  assert.deepEqual(await reached.gate.check('p'), { sessionPercent: 100, weekPercent: 100, resetsAt: null, pausedBy: 'quota' });
  const bare = setup({ answers: [{ rate_limit: { limit_reached: true } }] });
  assert.deepEqual(await bare.gate.check('p'), { sessionPercent: 100, weekPercent: null, resetsAt: null, pausedBy: 'quota' });
  const onlyWeek = setup({ answers: [{ rate_limit: { limit_reached: true, primary_window: window(5, WEEK) } }] });
  assert.deepEqual((await onlyWeek.gate.check('p')).pausedBy, 'quota');
});

test('a window with no length, or none that is a session or a week, is no reading', async () => {
  const odd = setup({ answers: [{ rate_limit: { primary_window: window(10, 0), secondary_window: window(10, 86_400 * 2) } }] });
  assert.equal((await odd.gate.check('p')).pausedBy, 'unreadable');
  const noPercent = setup({ answers: [{ rate_limit: { primary_window: { limit_window_seconds: HOURS5 }, secondary_window: 'x' } }] });
  assert.equal((await noPercent.gate.check('p')).pausedBy, 'unreadable');
  const noLength = setup({ answers: [{ rate_limit: { primary_window: { used_percent: 10 } } }] });
  assert.equal((await noLength.gate.check('p')).pausedBy, 'unreadable');
});

test('not signed in, an unreadable answer, a failed ask: the gate fails closed unless the project runs without quota', async () => {
  for (const answer of [null, 'junk', {}, { rate_limit: 'x' }, new Error('offline')]) {
    assert.equal((await setup({ answers: [answer], mode: null }).gate.check('p')).pausedBy, 'unreadable');
  }
  const free = setup({ answers: [null], settings: { ...SETTINGS, runWithoutQuota: true } });
  assert.equal((await free.gate.check('p')).pausedBy, null);
});

test("a failed ask is held back like Claude Code's: the last good reading stands in, as old as Codex said it", async () => {
  const { gate, calls, clock } = setup({ answers: [{ rate_limit: { primary_window: window(30, HOURS5) }, readAt: NOW - 14 * 60_000 }, new Error('x'), new Error('x')] });
  await gate.check('p');
  clock.t += 60_000;
  assert.equal((await gate.check('p')).sessionPercent, 30);
  assert.equal(calls.fetch, 2);
  clock.t += 60_000;
  assert.equal((await gate.check('p')).pausedBy, 'unreadable');
});

test('an API key has no window to read: nothing is asked, and the factory is not paused by it', async () => {
  const { gate, calls } = setup({ mode: 'apikey' });
  assert.deepEqual(await gate.check('p'), { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: null });
  assert.equal(calls.fetch, 0);
});

test("the last good reading is kept under a key of its own, apart from Claude Code's", async () => {
  const kept = new Map();
  const stored = { load: (key) => kept.get(key), save: (key, good) => kept.set(key, good) };
  const { gate } = setup({ answers: [{ rate_limit: { primary_window: window(30, HOURS5) } }], stored });
  await gate.check('p');
  assert.deepEqual([...kept.keys()], ['codex:\0default']);
  const again = setup({ answers: [new Error('offline')], stored });
  assert.equal((await again.gate.check('p')).sessionPercent, 30, 'a new process starts from the reading the store kept');
});
