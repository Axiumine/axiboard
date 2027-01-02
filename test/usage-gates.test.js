// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The gates that hold work back when a plan is almost used up, over the real usage cache (src/main/usage-cache.ts): the
// reserve of the automatic work, the limit on the sessions that sessions start, and the software factory. What the CLI
// answers is made up.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

/** How full each account is, by its CLAUDE_CONFIG_DIR ('': none), and the accounts that were read. */
const plans = { percents: {}, read: [] };
const reader = paths.file('src/main/claude-usage');
const real = require(reader);
require.cache[reader].exports = {
  ...real,
  readClaudeUsage: async (configDir) => {
    plans.read.push(configDir);
    return { limits: [{ kind: 'session', percent: plans.percents[configDir ?? ''] }] };
  },
};
const { connectUsageSource, NotThisTime, NoUsage } = require(paths.file('src/main/usage-source'));
connectUsageSource({ getSetting: () => null, env: {}, version: '1', log: { info() {} } });

const { claudeUsage, createUsageCache } = require(paths.file('src/main/usage-cache'));
const { createLaunchQuota } = require(paths.file('src/main/launch-quota'));
const { LaunchLimits } = require(paths.file('src/main/launch-limits'));
const { quotaReserve } = require(paths.file('src/main/agents/quota-reserve'));
const { UNATTENDED_DEFAULTS } = require(paths.file('src/main/agents/unattended-settings'));
const { createQuotaGate } = require(paths.file('src/main/factory/quota'));
const { configDirOf } = require(paths.file('src/main/app/factory-launch'));
const { registerUsage } = require(paths.file('src/main/ipc/app-usage'));
const { createClaudeAccounts } = require(paths.file('src/main/claude-accounts'));
const { defaultFactorySettings } = require(paths.file('src/common/factory/settings'));

const MINUTE = 60_000;
/** Noon, by the computer's calendar. */
const START = new Date(2027, 0, 4, 12).getTime();

/** The three gates over one cache. `clock.fails`: what the CLI fails with now, if it does, after `clock.failsAfter`. */
function gatesOver(clock) {
  const asked = [];
  const cache = createUsageCache({
    name: 'Claude Code',
    read: async () => {
      asked.push((clock.now - START) / MINUTE);
      const failure = clock.fails();
      if (failure) {
        clock.now += clock.failsAfter;
        throw failure;
      }
      return { limits: [{ kind: 'session', percent: 95, resets_at: new Date(START + 300 * MINUTE).toISOString() }] };
    },
    stillOpen: (usage) => usage,
    transform: (usage) => usage,
    now: () => clock.now,
    log: () => {},
  });
  const now = () => clock.now;
  const usage = createLaunchQuota({ claudeUsage: cache.raw, codexUsage: async () => ({}), codexAuthMode: () => null, claudeAccountOf: () => null, accounts: { has: () => false, configDir: () => null }, now });
  quotaReserve.connect({ settings: () => ({ ...UNATTENDED_DEFAULTS, reserveDay: 80, unread: 'start' }), usage: (cli, projectId) => usage(cli, projectId), now: () => new Date(clock.now), agentOver: () => null, warn: () => {} });
  const limits = new LaunchLimits({ db: { getMeta: () => null, countLaunchedBy: () => 0 }, liveStates: () => [], usage });
  const factory = createQuotaGate({ fetchUsage: cache.raw, configDirOf: () => undefined, settings: () => ({ ...defaultFactorySettings(), runWithoutQuota: true }), now });
  const open = async () => {
    const held = { reserve: await quotaReserve.held('claude', 'p'), sessions: await limits.quotaRefusal('claude', 'p', { agentSessionsQuotaPercent: 80 }), factory: (await factory.check('p')).pausedBy };
    return Object.keys(held).filter((gate) => held[gate] === null);
  };
  return { asked, bar: (isByHand) => cache.transformed(undefined, isByHand), open };
}

const MUTE = new NoUsage('Claude Code did not answer in time.');
const WITHOUT_LIMITS = new NotThisTime('Claude Code gave no limits.');

/**
 * An account at 95% for `minutes`: the bar asks every five minutes and the gates every minute. `failure(minute)`: what the
 * CLI fails with then, if it does, after `failsAfter`; `byHand`: the minutes of the refresh button.
 */
async function passing({ minutes, failure, failsAfter = 0, byHand = [] }) {
  const clock = { now: START, failsAfter, fails: () => failure((clock.now - START) / MINUTE) };
  const { asked, bar, open } = gatesOver(clock);
  const opened = [];
  for (let minute = 0; minute <= minutes; minute += 1) {
    clock.now = START + minute * MINUTE;
    if (byHand.includes(minute)) await bar(true);
    else if (minute % 5 === 0) await bar(false);
    opened.push(...(await open()).map((gate) => ({ gate, minute })));
  }
  return { asked, opened };
}

test('a CLI that fails for some minutes opens no gate of an account that is almost used up', async () => {
  const { asked, opened } = await passing({ minutes: 24, failure: (minute) => (minute >= 4 && minute <= 12 ? MUTE : null) });
  assert.deepEqual(opened, []);
  assert.deepEqual(asked, [0, 5, 10, 15, 20]);
});

test('it is asked again as soon as the last answer holds no more, when it failed while that one still held', async () => {
  const lacking = await passing({ minutes: 30, failure: (minute) => ([5, 6, 11].includes(minute) ? WITHOUT_LIMITS : null) });
  assert.deepEqual(lacking, { asked: [0, 5, 6, 11, 16, 21, 26], opened: [] });
  const byHand = await passing({ minutes: 30, failure: (minute) => (minute >= 1 && minute <= 13 ? MUTE : null), byHand: [1, 2, 3] });
  assert.deepEqual(byHand, { asked: [0, 1, 2, 3, 8, 13, 16, 21, 26], opened: [] });
});

test('a reading that started while the last answer held, and failed after it, is made again when a gate next looks', async () => {
  const { asked, opened } = await passing({ minutes: 30, failure: (minute) => (minute >= 5 && minute <= 15 ? MUTE : null), failsAfter: 45_000 });
  // The gates looked at 15:45, and look again after a minute.
  assert.deepEqual(asked, [0, 5, 10, 15, 17, 22, 27]);
  assert.deepEqual([...new Set(opened.map(({ minute }) => minute))], [15, 16]);
});

test('a CLI that fails at that moment too is then asked every 15 minutes', async () => {
  const { asked } = await passing({ minutes: 50, failure: (minute) => (minute >= 5 ? MUTE : null) });
  assert.deepEqual(asked, [0, 5, 10, 15, 16, 31, 46]);
});

test('whenever a CLI fails, and for how long, the gates open only when it also fails at the moment the last answer holds no more', async () => {
  const cases = [MUTE, WITHOUT_LIMITS].flatMap((failure) => Array.from({ length: 15 * 12 }, (_, i) => ({ failure, from: 1 + Math.floor(i / 12), length: 1 + (i % 12) })));
  let withOpen = 0;
  for (const { failure, from, length } of cases) {
    const fails = (minute) => minute >= from && minute < from + length;
    const { asked, opened } = await passing({ minutes: from + length + 20, failure: (minute) => (fails(minute) ? failure : null) });
    const ends = Math.max(...asked.filter((minute) => minute < from)) + 16;
    const what = `${failure.message} From ${from}, for ${length} minutes`;
    assert.equal(opened[0]?.minute, fails(ends) ? ends : undefined, what);
    if (opened.length) withOpen += 1;
  }
  assert.ok(withOpen > 0 && withOpen < cases.length / 20, `${withOpen} of ${cases.length}`);
});

/** The accounts of an app that was started with a CLAUDE_CONFIG_DIR: that folder, and ~/.claude. */
function startedFor(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'usage-gates-')));
  const own = path.join(home, '.claude-work');
  fs.mkdirSync(own);
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = own;
  t.after(() => {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = before;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const settings = {};
  const accounts = createClaudeAccounts({ home, env: { CLAUDE_CONFIG_DIR: own }, getSetting: (key) => settings[key], setSetting: (key, value) => (settings[key] = value) });
  Object.assign(plans, { percents: { [own]: 95, '': 10 }, read: [] });
  return { home, own, accounts };
}

test('an app started for another folder shows the usage of ~/.claude as that of ~/.claude, and its own as its own', async (t) => {
  const { home, own, accounts } = startedFor(t);
  const app = {};
  registerUsage({ handle: (channel, run) => (app[channel] = (...args) => run(null, ...args)) }, { DEFAULT_HARNESS: 'claude', harnessEnabled: () => true, claudeAccounts: accounts, STATS_CACHE_PATH: path.join(home, 'stats.json'), fs, console, log: console, refreshStatsCache: async () => ({ stats: null }) });
  const session = (usage) => usage.limits[0].percent;
  assert.equal(session((await app['refresh-stats']('default')).usage), 10);
  assert.equal(session(await app['get-usage']('default')), 10);
  assert.equal(session(await app['get-usage']()), 95);
  assert.equal(session(await app['get-usage'](own)), 95);
  assert.equal(session((await app['refresh-stats']()).usage), 95);
  assert.deepEqual(plans.read, [null, own], 'each read once');
});

test('each gate looks at the account the work would run on: ~/.claude for who chose it, the one of the app for who chose none', async (t) => {
  const { accounts } = startedFor(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 10 * MINUTE });
  const now = () => Date.now();
  const projects = { claudeAccountOf: (id) => ({ home: 'default' })[id] ?? null };
  const usage = createLaunchQuota({ claudeUsage: claudeUsage.raw, codexUsage: async () => ({}), codexAuthMode: () => null, claudeAccountOf: projects.claudeAccountOf, accounts, now });
  assert.equal((await usage('claude', 'home')).sessionPercent, 10);
  assert.equal((await usage('claude', 'plain')).sessionPercent, 95);
  assert.equal((await usage('claude', null, 'default')).sessionPercent, 10);
  const factory = createQuotaGate({ fetchUsage: claudeUsage.raw, configDirOf: (id) => configDirOf({ projects, claudeAccounts: accounts }, id), settings: defaultFactorySettings, now });
  assert.equal((await factory.check('home')).pausedBy, null);
  assert.equal((await factory.check('plain')).pausedBy, 'quota');
  assert.equal((await factory.check('home')).pausedBy, null, 'neither stands in for the other');
});
