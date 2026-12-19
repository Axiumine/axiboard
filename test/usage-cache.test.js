// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The usage cache (src/main/usage-cache.ts): one question to the usage endpoint for each account every minute, shared by
// the status bar (the usage as it shows it) and the factory's quota gate (the answer of the endpoint).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { claudeUsage, createUsageCache } = require(paths.file('src/main/usage-cache'));

function rig(over = {}) {
  const clock = { t: 1_000_000 };
  const asked = [];
  const cache = createUsageCache({
    fetchRaw: async (dir) => { asked.push(dir ?? null); return { dir: dir ?? null, n: asked.length }; },
    transform: (raw) => ({ shown: raw.n }),
    now: () => clock.t,
    ...over,
  });
  return { cache, clock, asked };
}

test('an account is asked once a minute, whoever asks and whatever they read', async () => {
  const { cache, clock, asked } = rig();
  assert.deepEqual(await cache.raw('/work'), { dir: '/work', n: 1 });
  assert.deepEqual(await cache.transformed('/work'), { shown: 1 }, 'the status bar reads the answer the quota gate asked for');
  assert.deepEqual(await cache.raw('/work'), { dir: '/work', n: 1 });
  clock.t += 59_999;
  await cache.raw('/work');
  assert.equal(asked.length, 1, 'still kept at 59.999 s');
  clock.t += 1;
  assert.deepEqual(await cache.transformed('/work'), { shown: 2 }, 'asked again at a minute');
  assert.equal(asked.length, 2);
});

test('each account has its own answer, and the app\'s own account is null or no folder at all', async () => {
  const { cache, asked } = rig();
  await cache.raw('/a');
  await cache.raw('/b');
  assert.deepEqual(await cache.raw(null), { dir: null, n: 3 });
  assert.deepEqual(await cache.raw(undefined), { dir: null, n: 3 }, 'null and undefined are the same account');
  assert.deepEqual(asked, ['/a', '/b', null]);
});

test('a force asks again, and the answer it gets is the one kept', async () => {
  const { cache, asked } = rig();
  await cache.raw('/a');
  assert.deepEqual(await cache.raw('/a', true), { dir: '/a', n: 2 });
  assert.deepEqual(await cache.transformed('/a'), { shown: 2 });
  assert.deepEqual(await cache.transformed('/a', true), { shown: 3 });
  assert.equal(asked.length, 3);
});

test('two askers at once share one question', async () => {
  const { cache, asked } = rig();
  const [one, two] = await Promise.all([cache.raw('/a'), cache.transformed('/a')]);
  assert.equal(one.n, 1);
  assert.deepEqual(two, { shown: 1 });
  assert.equal(asked.length, 1);
});

test('a failed question rejects for the quota gate, which reads it as no answer, and is an error answer for the status bar', async () => {
  const { cache, asked } = rig({ fetchRaw: async () => { throw new Error('offline'); } });
  await assert.rejects(cache.raw('/a'), /offline/);
  assert.deepEqual(await cache.transformed('/a'), { _error: true, message: 'offline' });
  assert.equal(asked.length, 0);
});

test('the one the app uses is built over the real usage endpoint and is the same everywhere it is read', () => {
  assert.equal(typeof claudeUsage.raw, 'function');
  assert.equal(typeof claudeUsage.transformed, 'function');
  assert.equal(require(paths.file('src/main/usage-cache')).claudeUsage, claudeUsage);
});
