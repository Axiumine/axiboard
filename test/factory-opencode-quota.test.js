// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-quota.ts: the quota source of OpenCode. What OpenRouter says of the key, and a limit a run reported, pause OpenCode and
// nothing else; with nothing exhausted nothing is measured.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createLimitHold, createOpenCodeQuota } = require(srcPaths.file('src/main/factory/opencode-quota'));
const { defaultFactorySettings } = require(srcPaths.file('src/common/factory/settings'));

const NOW = Date.UTC(2026, 11, 18, 10, 0, 0);
const AGREED = { providerConsents: { opencode: '2026-12-18T08:00:00.000Z' } };
const FREE = 'openrouter/z-ai/glm:free';
const PAID = 'openrouter/z-ai/glm';
const IDLE = { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: null };
const settingsOf = (providers, providerModels, consent = AGREED) => ({ ...defaultFactorySettings(), ...consent, providers, providerModels });

/** A source over scripted answers of OpenRouter: `answers.free` and `answers.paid`; `asked` lists what it was asked. */
function setup({ settings, answers = {} }) {
  const clock = { t: NOW };
  const asked = [];
  const hold = createLimitHold(() => clock.t);
  const quota = createOpenCodeQuota(
    {
      settings: () => settings,
      pause: async (usesFree) => {
        asked.push(usesFree);
        return (usesFree ? answers.free : answers.paid) ?? null;
      },
      now: () => clock.t,
    },
    hold,
  );
  return { quota, hold, asked, clock };
}

test('nothing exhausted: nothing is measured and nothing pauses, and OpenRouter is asked for the kind of model the stages use', async () => {
  const free = setup({ settings: settingsOf({ intake: 'opencode' }, { intake: FREE }) });
  assert.deepEqual(await free.quota.check('p'), IDLE);
  assert.deepEqual(free.asked, [true]);
  const paid = setup({ settings: settingsOf({ spec: 'opencode', approve: 'opencode' }, { spec: PAID, approve: PAID }) });
  assert.deepEqual(await paid.quota.check('p'), IDLE);
  assert.deepEqual(paid.asked, [false]);
  const unnamed = setup({ settings: settingsOf({ spec: 'opencode', approve: 'opencode' }, { approve: PAID }) });
  await unnamed.quota.check('p');
  assert.deepEqual(unnamed.asked, [false], 'a stage with no model of its own is on the key that pays');
  const bare = setup({ settings: settingsOf({ spec: 'opencode' }, undefined) });
  await bare.quota.check('p');
  assert.deepEqual(bare.asked, [false]);
});

test('no stage on OpenCode (or no consent): OpenRouter is not asked at all', async () => {
  const none = setup({ settings: settingsOf(undefined, undefined) });
  const noConsent = setup({ settings: settingsOf({ intake: 'opencode' }, { intake: FREE }, {}) });
  for (const one of [none, noConsent]) {
    assert.deepEqual(await one.quota.check('p'), IDLE);
    assert.deepEqual(one.asked, []);
  }
});

test('the free requests of the day used up pause OpenCode until OpenRouter says, the spending limit likewise, with the reason of the first', async () => {
  const until = '2026-12-19T00:00:00.000Z';
  const free = setup({ settings: settingsOf({ intake: 'opencode' }, { intake: FREE }), answers: { free: { reason: 'free', until } } });
  assert.deepEqual(await free.quota.check('p'), { sessionPercent: null, weekPercent: null, resetsAt: until, pausedBy: 'quota' });
  const paid = setup({ settings: settingsOf({ intake: 'opencode' }, { intake: PAID }), answers: { paid: { reason: 'limit', until: null } } });
  assert.deepEqual(await paid.quota.check('p'), { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: 'quota' });
  const mixed = setup({ settings: settingsOf({ intake: 'opencode', spec: 'opencode' }, { intake: FREE, spec: PAID }), answers: { paid: { reason: 'limit', until } } });
  assert.equal((await mixed.quota.check('p')).pausedBy, 'quota');
  assert.deepEqual(mixed.asked, [true, false]);
});

test('a limit a run reported holds OpenCode until the time the provider asked for, then lets it go', async () => {
  const one = setup({ settings: settingsOf({ intake: 'opencode' }, { intake: FREE }) });
  one.hold.set({ kind: 'quota', retryAfterMs: 10 * 60_000 });
  assert.deepEqual(await one.quota.check('p'), { sessionPercent: null, weekPercent: null, resetsAt: new Date(NOW + 10 * 60_000).toISOString(), pausedBy: 'quota' });
  assert.deepEqual(one.asked, [], 'a held limit needs no question to OpenRouter');
  one.clock.t += 10 * 60_000;
  assert.deepEqual(await one.quota.check('p'), IDLE);
});

test('a limit that says no time is held for a default, a quota longer than a rate, never past six hours, and the longest hold stands', () => {
  const clock = { t: NOW };
  const hold = createLimitHold(() => clock.t);
  assert.equal(hold.until(), null);
  hold.set({ kind: 'rate', retryAfterMs: null });
  assert.equal(hold.until(), NOW + 2 * 60_000);
  hold.set({ kind: 'quota', retryAfterMs: null });
  assert.equal(hold.until(), NOW + 30 * 60_000);
  hold.set({ kind: 'rate', retryAfterMs: null });
  assert.equal(hold.until(), NOW + 30 * 60_000, 'a shorter one does not shorten it');
  hold.set({ kind: 'quota', retryAfterMs: 99 * 3_600_000 });
  assert.equal(hold.until(), NOW + 6 * 3_600_000);
  hold.set({ kind: 'rate', retryAfterMs: -5 });
  assert.equal(hold.until(), NOW + 6 * 3_600_000);
  clock.t += 6 * 3_600_000;
  assert.equal(hold.until(), null);
});
