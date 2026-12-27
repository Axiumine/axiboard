// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When the pull requests of the sessions are found and asked about, and what the windows hear and may ask (src/main/app/session-pull-requests-wiring.ts).
const { test, afterEach, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');

const { wireSessionPullRequests, FIRST_LOOK_MS } = require(paths.file('src/main/app/session-pull-requests-wiring'));
const { SessionPullRequests } = require(paths.file('src/main/session-pull-requests'));

const MINUTE = 60_000;
const url = (number) => `https://github.com/o/shop/pull/${number}`;
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000_000_000 });
});
afterEach(() => {
  mock.timers.reset();
});

function rig({ settings = {}, maintained = { done: true } } = {}) {
  const database = memoryDatabase();
  database.exec(`CREATE TABLE session_cache (sessionId TEXT PRIMARY KEY, modified TEXT);
    CREATE TABLE session_meta (sessionId TEXT PRIMARY KEY, archived INTEGER DEFAULT 0);`);
  const h = { settings, jobs: [], asked: 0, emitted: [], state: 'OPEN', links: new SessionPullRequests(database), found: () => {} };
  const ipc = fakeIpc();
  const sinks = [];
  h.links.note('s', [url(1)]);
  database.prepare('INSERT INTO session_cache (sessionId, modified) VALUES (?, ?)').run('s', new Date().toISOString());
  wireSessionPullRequests(ipc.ipcMain, {
    db: {
      database,
      getSetting: (key) => h.settings[key] ?? null,
      setSetting: (key, value) => {
        h.settings[key] = value;
      },
    },
    indexer: {
      maintain: async (job) => {
        h.jobs.push(job.kind);
        h.found();
        return maintained;
      },
    },
    wrappers,
    emit: (...args) => {
      h.emitted.push(args);
    },
    addSink: (sink) => {
      sinks.push(sink);
    },
    graphql: async (target, query, variables) => {
      h.asked += 1;
      const asked = Object.keys(variables).filter((name) => /^n\d/.test(name));
      return { ok: true, data: { repository: Object.fromEntries(asked.map((name) => [name.replace('n', 'p'), { number: variables[name], url: url(variables[name]), state: h.state, title: 'T' }])) } };
    },
  });
  h.say = (channel, ...args) => {
    for (const sink of sinks) sink(channel, args);
  };
  h.minutes = async (count) => {
    for (let i = 0; i < count; i++) {
      mock.timers.tick(MINUTE);
      await settle();
    }
  };
  const given = async () => (await ipc.invoke('get-session-pull-requests')).bySession;
  return { invoke: ipc.invoke, given, h };
}

test('the transcripts of before are read once, after the start, then GitHub is asked; the windows hear when something changed', async () => {
  const { h, given } = rig();
  h.found = () => {
    h.links.note('old', [url(2)]);
  };
  await settle();
  assert.deepEqual([h.jobs, h.asked], [[], 0], 'the start of the app comes first');
  mock.timers.tick(FIRST_LOOK_MS);
  await settle();
  assert.deepEqual([h.jobs, h.asked, h.settings.sessionPullRequestsFound], [['find-pull-requests'], 1, true]);
  assert.deepEqual(h.emitted, [['session-pull-requests-changed'], ['session-pull-requests-changed']], 'what was found, then how it is');
  const all = await given();
  assert.deepEqual([all.s[0].state, all.old[0].number], ['OPEN', 2]);
  h.emitted.length = 0;
  await h.minutes(1);
  assert.equal(h.asked, 2);
  assert.equal(h.emitted.length, 1, 'the time it was read is another');
  assert.deepEqual(rig({ settings: { sessionPullRequestsFound: true } }).h.jobs, []);
});

test('a reading of the old transcripts that failed is tried at the next start, one that was done is not done again', async () => {
  const failed = rig({ maintained: { error: 'busy' } });
  const done = rig({ settings: { sessionPullRequestsFound: true } });
  mock.timers.tick(FIRST_LOOK_MS);
  await settle();
  assert.deepEqual([failed.h.jobs.length, failed.h.settings.sessionPullRequestsFound, failed.h.asked], [1, undefined, 1]);
  assert.deepEqual([done.h.jobs, done.h.asked], [[], 1]);
});

test('GitHub is asked less while the window is hidden, and at once when it is back', async () => {
  const { h } = rig({ settings: { sessionPullRequestsFound: true } });
  h.say('window-visibility', false);
  await h.minutes(12);
  assert.equal(h.asked, 1);
  h.say('window-visibility', true);
  h.say('window-visibility', true);
  await settle();
  assert.equal(h.asked, 2);
});

test("a link the worker found, or a new session's real id, reaches the windows", async () => {
  const { h, given } = rig();
  h.say('projects-changed');
  h.say('something-else');
  assert.deepEqual(h.emitted, []);
  h.links.note('t', [url(3)]);
  h.say('projects-changed');
  await settle();
  assert.ok(h.emitted.length >= 1);
  assert.equal((await given()).t[0].state, 'OPEN', 'it is asked about at once');
  h.say('session-detected', 't', 'real');
  assert.deepEqual(Object.keys(await given()), ['s', 'real']);
});

test('the switch turned off: nothing is asked, and the windows have none', async () => {
  const { h, given } = rig({ settings: { global: { sessionPullRequests: false } } });
  await h.minutes(3);
  assert.equal(h.asked, 0);
  assert.deepEqual(await given(), {});
  h.settings.global = {};
  h.say('global-settings-changed', { changed: ['sessionPullRequests'] });
  await settle();
  assert.equal(h.asked, 1);
  assert.deepEqual(Object.keys(await given()), ['s']);
});

test('the user links one and takes one away', async () => {
  const { h, invoke, given } = rig();
  assert.deepEqual(await invoke('link-pull-request', 'u', `${url(4)}/files`), { ok: true });
  assert.deepEqual(h.emitted.length, 1);
  assert.equal((await given()).u[0].number, 4);
  assert.deepEqual(await invoke('unlink-pull-request', 'u', url(4)), { ok: true });
  assert.deepEqual([Object.keys(await given()), h.emitted.length], [['s'], 2]);
  for (const args of [
    ['', url(4)],
    ['u', ''],
    [7, url(4)],
  ])
    assert.deepEqual(await invoke('link-pull-request', ...args), { error: 'Nothing to link.' });
});
