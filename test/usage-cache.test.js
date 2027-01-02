// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The usage cache (src/main/usage-cache.ts): the CLI of an account is asked how much of its plan is used once every five
// minutes at most, one CLI at a time in the whole app, and who asks gets the last answer with when it was read.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { claudeUsage, codexUsage, createUsageCache } = require(paths.file('src/main/usage-cache'));
const { connectUsageSource, NotThisTime, NoUsage } = require(paths.file('src/main/usage-source'));

const START = 1_000_000_000;
const MINUTE = 60_000;

/** A cache over a CLI that is made up. `world.fails`: what it cannot do now. `world.held`: a read that waits to be let go. */
function rig(name = 'Claude Code', own) {
  const world = { now: START, asked: [], running: 0, most: 0, fails: null, held: null, resets: null, log: [] };
  const cache = createUsageCache({
    name,
    ...(own && { own }),
    read: async (dir) => {
      world.asked.push(dir);
      world.running += 1;
      world.most = Math.max(world.most, world.running);
      await (world.held ?? new Promise(setImmediate));
      world.running -= 1;
      if (world.fails) throw world.fails instanceof Error ? world.fails : new NoUsage(world.fails);
      return { n: world.asked.length, resets: world.resets };
    },
    stillOpen: (usage, now) => (usage.resets !== null && usage.resets <= now ? null : usage),
    transform: ({ n }) => ({ shown: n }),
    now: () => world.now,
    log: (line) => world.log.push(line),
  });
  return { cache, world };
}

test('an account is asked every five minutes, whoever asks and whatever they read, and the answer says when it was read', async () => {
  const { cache, world } = rig();
  assert.deepEqual(await cache.raw('/work'), { n: 1, resets: null, readAt: START });
  assert.deepEqual(await cache.transformed('/work'), { shown: 1, readAt: START }, 'the status bar reads what the quota gate asked for');
  world.now += 4 * MINUTE;
  assert.deepEqual(await cache.transformed('/work'), { shown: 1, readAt: START });
  assert.equal(world.asked.length, 1);
  world.now += MINUTE - 20;
  assert.deepEqual(await cache.transformed('/work'), { shown: 2, readAt: world.now }, 'a timer of five minutes that is a little early does not find the old answer');
});

test("each account has its own answer: none named is the app's own, and null is ~/.claude", async () => {
  const { cache, world } = rig('Claude Code', () => '/own');
  await cache.raw('/a');
  await cache.raw();
  assert.equal((await cache.raw('/own')).n, 2, 'the same account by its folder');
  assert.equal((await cache.raw(null)).n, 3);
  assert.equal((await cache.latest()).n, 2);
  assert.equal((await cache.transformed(null)).shown, 3);
  assert.deepEqual(world.asked, ['/a', '/own', null]);
  const plain = rig();
  await plain.cache.raw();
  assert.equal((await plain.cache.raw(null)).n, 1, 'an app started for no folder has the one of ~/.claude');
});

test('who asks by hand has a new answer, but not within a minute of the last one', async () => {
  const { cache, world } = rig();
  await cache.raw('/a');
  world.now += MINUTE - 1;
  assert.equal((await cache.raw('/a', true)).n, 1);
  world.now += 1;
  assert.equal((await cache.raw('/a', true)).n, 2);
  assert.equal((await cache.transformed('/a')).shown, 2);
});

test('who asks for an account that is being read shares the answer, and two CLIs never run together', async () => {
  const one = rig();
  const other = rig('Codex');
  const both = { running: 0, most: 0 };
  for (const { world } of [one, other])
    Object.defineProperty(world, 'running', {
      get: () => both.running,
      set: (running) => {
        both.running = running;
        both.most = Math.max(both.most, running);
      },
    });
  const answers = await Promise.all([one.cache.raw('/a'), one.cache.transformed('/a'), one.cache.raw('/a', true), one.cache.raw('/b'), other.cache.raw()]);
  assert.deepEqual([answers[0].n, answers[1].shown, answers[2].n], [1, 1, 1]);
  assert.deepEqual([one.world.asked, other.world.asked, both.most], [['/a', '/b'], [null], 1]);
});

test('after a failure it waits five minutes, then fifteen each time, and says why there is nothing', async () => {
  const { cache, world } = rig();
  world.fails = 'Claude Code did not answer in time.';
  await assert.rejects(cache.raw('/a'), /in time/);
  assert.deepEqual(await cache.transformed('/a'), { _error: true, message: 'Claude Code did not answer in time.' });
  const waited = [];
  for (let minute = 1; minute <= 36; minute += 1) {
    world.now += MINUTE;
    const before = world.asked.length;
    await cache.transformed('/a');
    if (world.asked.length > before) waited.push(minute);
  }
  assert.deepEqual(waited, [5, 20, 35]);
  world.fails = null;
  assert.equal((await cache.transformed('/a', true)).shown, 5, 'by hand it does not wait that long');
  world.now += 5 * MINUTE;
  await cache.raw('/a');
  assert.equal(world.asked.length, 6, 'one that answered is asked every five minutes again');
});

test('an answer without the limits is asked for once more after a minute, then as after any failure', async () => {
  const { cache, world } = rig();
  world.fails = new NotThisTime('not this time');
  const waits = [];
  for (const minutes of [1, 5, 15, 15]) {
    await assert.rejects(cache.raw('/a'), /not this time/);
    const asked = world.asked.length;
    world.now += minutes * MINUTE - 6000;
    await assert.rejects(cache.raw('/a'), /not this time/);
    waits.push(world.asked.length - asked);
    world.now += 6000;
  }
  assert.deepEqual(waits, [0, 0, 0, 0], 'none before its time');
  assert.equal(world.asked.length, 4);
  world.fails = null;
  await cache.raw('/a');
  world.fails = new NotThisTime('not this time');
  world.now += 20 * MINUTE;
  await assert.rejects(cache.raw('/a'), /not this time/);
  world.now += MINUTE;
  world.fails = null;
  assert.equal((await cache.raw('/a')).n, 7, 'an answer in between gives it its minute again');
});

test('an answer stands in for a failed read until it is fifteen minutes old', async () => {
  const { cache, world } = rig();
  await cache.raw('/a');
  world.fails = 'offline';
  world.now += 15 * MINUTE;
  assert.deepEqual(await cache.raw('/a'), { n: 1, resets: null, readAt: START });
  world.now += MINUTE;
  await assert.rejects(cache.raw('/a'), /offline/);
  assert.deepEqual(await cache.transformed('/a'), { _error: true, message: 'offline' });
});

test('an answer whose limits have all started again is none, and the page says so', async () => {
  const { cache, world } = rig();
  world.resets = START + MINUTE;
  await cache.raw('/a');
  world.now += MINUTE;
  const { _error: isError, message } = await cache.transformed('/a');
  assert.equal(isError, true);
  assert.match(message, /started again/);
  assert.equal(world.asked.length, 1);
});

test('who cannot wait takes the last answer and has a new one read for the next time', async () => {
  const { cache, world } = rig();
  assert.equal((await cache.latest('/a')).n, 1, 'with none it waits');
  world.now += 6 * MINUTE;
  let letGo;
  world.held = new Promise((resolve) => (letGo = resolve));
  assert.equal((await cache.latest('/a')).n, 1);
  letGo();
  assert.equal((await cache.raw('/a')).n, 2);
  world.fails = 'offline';
  world.now += 6 * MINUTE;
  assert.equal((await cache.latest('/a')).n, 2, 'a read that fails meanwhile is nobody’s error');
  await cache.raw('/a');
  world.now += 16 * MINUTE;
  await assert.rejects(cache.latest('/a'), /offline/);
});

test('who can wait only so long gets the last answer then, or is told that the CLI is still being asked, and the reading goes on', { timeout: 30_000 }, async () => {
  const { cache, world } = rig();
  let letGo;
  world.held = new Promise((resolve) => (letGo = resolve));
  assert.deepEqual(await cache.transformed('/a', false, 20), { _error: true, message: 'Claude Code is still being asked. Look again in a minute.' });
  letGo();
  assert.equal((await cache.transformed('/a', false, 20_000)).shown, 1, 'what was asked for then');
  world.held = new Promise((resolve) => (letGo = resolve));
  world.now += 6 * MINUTE;
  assert.deepEqual(await cache.transformed('/a', false, 20), { shown: 1, readAt: START });
  letGo();
  assert.equal((await cache.transformed('/a')).shown, 2);
  assert.equal(world.asked.length, 2);
  world.fails = 'offline';
  world.now += 16 * MINUTE;
  assert.deepEqual(await cache.transformed('/a', false, 20_000), { _error: true, message: 'offline' });
});

test('the log has how each read went, how long it took and why it failed, and not for whom', async () => {
  const { cache, world } = rig();
  await cache.raw('/home/person/.claude-work');
  world.fails = 'Claude Code did not answer in time.';
  world.now += 5 * MINUTE;
  await cache.raw('/home/person/.claude-work');
  assert.deepEqual(world.log, ['[usage] Claude Code: read in 0.0 s', '[usage] Claude Code: not read in 0.0 s: Claude Code did not answer in time.']);
});

test('an error nobody expected is said in words of ours, on the page and in the log', async () => {
  const { cache, world } = rig();
  world.fails = new TypeError("Cannot read properties of undefined (reading '/home/person')");
  assert.deepEqual(await cache.transformed('/a'), { _error: true, message: 'The usage of Claude Code could not be read.' });
  await assert.rejects(cache.raw('/a'), { message: 'The usage of Claude Code could not be read.' });
  assert.deepEqual(world.log, ['[usage] Claude Code: not read in 0.0 s: The usage of Claude Code could not be read.']);
});

test('the two the app uses start no CLI before the app says how, then ask the one of the user', { skip: process.platform === 'win32' ? 'a POSIX shell' : false }, async (t) => {
  assert.match((await claudeUsage.transformed('/none')).message, /still starting/);
  assert.match((await codexUsage.transformed()).message, /still starting/);

  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-cache-'));
  const before = process.env.CLAUDE_CONFIG_DIR;
  t.after(() => {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = before;
    fs.rmSync(home, { recursive: true, force: true });
  });
  process.env.CLAUDE_CONFIG_DIR = path.join(home, 'own');
  const report = `process.stdin.resume();
const percent = { [${JSON.stringify(path.join(home, 'own'))}]: 11, [${JSON.stringify(path.join(home, 'work'))}]: 22 }[process.env.CLAUDE_CONFIG_DIR] ?? 33;
console.log(JSON.stringify({ type: 'assistant', usage_report: { rate_limits: { limits: [{ kind: 'weekly_all', percent }] } } }));`;
  const server = `require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { id } = JSON.parse(line);
  if (id) console.log(JSON.stringify({ id, result: { rateLimits: { primary: { usedPercent: 33 } } } }));
});`;
  for (const [name, text] of [
    ['claude', report],
    ['codex', server],
  ])
    fs.writeFileSync(path.join(home, name), `#!${process.execPath}\n${text}\n`, { mode: 0o755 });
  // A login shell may set PATH anew (Debian's /etc/profile does): the two programs stay the first it finds.
  for (const startup of ['.profile', '.zprofile']) fs.writeFileSync(path.join(home, startup), 'PATH="$HOME:$PATH"\n');
  const lines = [];
  connectUsageSource({ getSetting: () => ({ shellProfile: 'auto' }), env: { HOME: home, PATH: `${home}:${process.env.PATH}` }, version: '1', log: { info: (line) => lines.push(line) } });
  assert.equal((await claudeUsage.transformed(undefined)).weekAll, 11, "the app's own account");
  assert.equal((await claudeUsage.transformed(path.join(home, 'work'))).weekAll, 22);
  assert.equal((await claudeUsage.transformed(null)).weekAll, 33, '~/.claude, whatever folder the app was started for');
  assert.equal((await codexUsage.transformed(undefined, true)).limits?.[0].percent, undefined, 'asked a moment ago: not within a minute');
  assert.equal(lines.length, 3);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + MINUTE });
  assert.equal((await codexUsage.transformed(undefined, true)).limits[0].percent, 33);
});
