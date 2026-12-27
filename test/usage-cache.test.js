// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The usage cache (src/main/usage-cache.ts): one question to the usage endpoint for each account every minute, shared by
// the status bar (the usage as it shows it) and the factory's quota gate (the answer of the endpoint).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { fetchUsage: fetchCodexUsage } = require(paths.file('src/main/codex-auth'));
const { claudeUsage, createUsageCache, recentClaudeUsage, recentCodexUsage } = require(paths.file('src/main/usage-cache'));

function rig(over = {}) {
  const clock = { t: 1_000_000 };
  const asked = [];
  const cache = createUsageCache({
    fetchRaw: async (dir) => {
      asked.push(dir ?? null);
      return { dir: dir ?? null, n: asked.length };
    },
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

test("each account has its own answer, and the app's own account is null or no folder at all", async () => {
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
  const { cache, asked } = rig({
    fetchRaw: async () => {
      throw new Error('offline');
    },
  });
  await assert.rejects(cache.raw('/a'), /offline/);
  assert.deepEqual(await cache.transformed('/a'), { _error: true, message: 'offline' });
  assert.equal(asked.length, 0);
});

test('the one the app uses is built over the real usage endpoint and is the same everywhere it is read', () => {
  assert.equal(typeof claudeUsage.raw, 'function');
  assert.equal(typeof claudeUsage.transformed, 'function');
  assert.equal(require(paths.file('src/main/usage-cache')).claudeUsage, claudeUsage);
});

/** Answers of the two usage endpoints, one after the other; `offline` is a question that fails. Nothing goes out. */
function endpoint(t, answers) {
  const world = { asked: 0 };
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  t.mock.method(globalThis, 'fetch', async () => {
    world.asked += 1;
    const { status = 200, retryAfter, body = {}, offline } = answers.shift();
    if (offline) throw new Error('offline');
    return new Response(JSON.stringify(body), { status, headers: retryAfter ? { 'retry-after': String(retryAfter) } : {} });
  });
  world.pass = (seconds) => t.mock.timers.tick(seconds * 1000);
  return world;
}

test('who can do with an older answer takes the last one for five minutes, whoever asked for it', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-cache-'));
  const before = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  t.after(() => {
    if (before === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = before;
    fs.rmSync(home, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(home, 'auth.json'), JSON.stringify({ tokens: { access_token: 'a-token' } }));
  const world = endpoint(t, [{ body: { n: 1 } }, { body: { n: 2 } }, { status: 429, retryAfter: 600 }, { body: { n: 4 } }, { offline: true }, { body: { n: 6 } }]);
  assert.equal((await recentCodexUsage()).n, 1, 'nobody asked yet');
  await fetchCodexUsage(); // the status bar
  world.pass(299);
  assert.deepEqual([(await recentCodexUsage()).n, world.asked], [2, 2]);
  world.pass(1);
  const limited = await recentCodexUsage();
  assert.equal(world.asked, 3);
  world.pass(599);
  assert.equal(await recentCodexUsage(), limited, 'asked too often: not before the time the endpoint says');
  world.pass(1);
  assert.equal((await recentCodexUsage()).n, 4);
  world.pass(300);
  await assert.rejects(recentCodexUsage(), /offline/);
  world.pass(59);
  await assert.rejects(recentCodexUsage(), /offline/);
  assert.equal(world.asked, 5, 'one that failed says why once more, for a minute');
  world.pass(1);
  assert.equal((await recentCodexUsage()).n, 6);
});

test('the last answer of a Claude account is that of the account', async () => {
  const { cache, clock } = rig();
  assert.equal(cache.last('/a'), null);
  const answer = cache.raw('/a');
  await cache.raw(null);
  assert.deepEqual([cache.last('/a').at, cache.last('/a').answer === answer, cache.last(null) === cache.last(undefined)], [clock.t, true, true]);
});

test('the plan of a Claude account without a login is asked of nobody', async (t) => {
  const world = endpoint(t, []);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-cache-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const first = await recentClaudeUsage(folder).catch((error) => error);
  const again = await recentClaudeUsage(folder).catch((error) => error);
  assert.deepEqual([again, world.asked], [first, 0]);
});
