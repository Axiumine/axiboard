// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// openrouter-quota.ts: what is left on the OpenRouter key, and when it pauses OpenCode (and only OpenCode).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createOpenRouterQuota } = require(srcPaths.file('factory/openrouter-quota'));

const KEY = 'sk-or-v1-QUOTA-SENTINEL-0123456789';
const NOW = Date.parse('2026-12-18T12:00:00Z');
const answerOf = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });

function setup({ answers = [], key = KEY } = {}) {
  const calls = [];
  const state = { t: NOW, key };
  const quota = createOpenRouterQuota({
    fetch: async (url, init) => {
      calls.push({ url, init });
      const next = answers[Math.min(calls.length, answers.length) - 1];
      if (next instanceof Error) throw next;
      return next;
    },
    key: async () => state.key,
    now: () => state.t,
  });
  return { quota, calls, state };
}

test('the key is sent as a bearer to /key, and the reading holds what is left', async () => {
  const { quota, calls } = setup({ answers: [answerOf({ limit_remaining: 2.5, limit_reset: '2027-01-01T00:00:00Z', free_model_daily_requests: { used: 3, limit: 50, remaining: 47 } })] });
  assert.deepEqual(await quota.read(), { limitRemaining: 2.5, limitResetAt: '2027-01-01T00:00:00.000Z', freeRemaining: 47, freeLimit: 50 });
  assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/key');
  assert.equal(calls[0].init.headers.authorization, `Bearer ${KEY}`);
});

test('fields under data or at the top, and the ones that are missing or odd, read as not known', async () => {
  const flat = setup({ answers: [{ ok: true, status: 200, json: async () => ({ limit_remaining: 1 }) }] });
  assert.deepEqual(await flat.quota.read(), { limitRemaining: 1, limitResetAt: null, freeRemaining: null, freeLimit: null });
  const odd = setup({ answers: [answerOf({ limit_remaining: 'x', limit_reset: 'soon', free_model_daily_requests: 5 })] });
  assert.deepEqual(await odd.quota.read(), { limitRemaining: null, limitResetAt: null, freeRemaining: null, freeLimit: null });
  const notObject = setup({ answers: [{ ok: true, status: 200, json: async () => 'text' }] });
  assert.equal(await notObject.quota.read(), null);
});

test('no key, an error answer or a failed ask is no reading, and pauses nothing', async () => {
  assert.equal(await setup({ key: null }).quota.read(), null);
  assert.equal(await setup({ key: null }).quota.pause(false), null);
  for (const answer of [{ ok: false, status: 401, json: async () => ({}) }, new Error('offline')]) {
    const { quota } = setup({ answers: [answer] });
    assert.equal(await quota.read(), null);
    assert.equal(await quota.pause(true), null);
  }
});

test('the reading is kept for a minute, and asked again for another key', async () => {
  const { quota, calls, state } = setup({ answers: [answerOf({ limit_remaining: 1 }), answerOf({ limit_remaining: 2 }), answerOf({ limit_remaining: 3 })] });
  await quota.read();
  state.t += 59_000;
  assert.equal((await quota.read()).limitRemaining, 1);
  state.t += 2000;
  assert.equal((await quota.read()).limitRemaining, 2);
  state.key = 'sk-or-v1-OTHER-0123456789';
  assert.equal((await quota.read()).limitRemaining, 3);
  assert.equal(calls.length, 3);
});

test('a spending limit that is used up pauses the paid models, not the free ones', async () => {
  const exhausted = answerOf({ limit_remaining: 0, limit_reset: '2027-01-01T00:00:00Z', free_model_daily_requests: { remaining: 10, limit: 50 } });
  const { quota } = setup({ answers: [exhausted] });
  assert.deepEqual(await quota.pause(false), { reason: 'The OpenRouter key has reached its spending limit.', until: '2027-01-01T00:00:00.000Z' });
  assert.equal(await quota.pause(true), null);
});

test('the free requests of the day used up pause the free models until midnight UTC, not the paid ones', async () => {
  const { quota } = setup({ answers: [answerOf({ limit_remaining: 5, free_model_daily_requests: { remaining: 0, limit: 50 } })] });
  assert.deepEqual(await quota.pause(true), { reason: 'The free requests of OpenRouter for today are used up.', until: '2026-12-19T00:00:00.000Z' });
  assert.equal(await quota.pause(false), null);
});

test('a key with no limit and requests left pauses nothing', async () => {
  const { quota } = setup({ answers: [answerOf({ limit_remaining: null, free_model_daily_requests: { remaining: 4 } })] });
  assert.equal(await quota.pause(false), null);
  assert.equal(await quota.pause(true), null);
});
