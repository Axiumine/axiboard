// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the windows ask of the unattended work (src/main/agents/unattended.ts and unattended-ipc.ts): Continue at the
// reset, "Send back", the waits, the queue of the night, the settings and the limit of an agent.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { unattendedHandlers, waitView } = require(paths.file('src/main/agents/unattended.ts'));
const { registerUnattended, nightChangeOf } = require(paths.file('src/main/agents/unattended-ipc.ts'));
const { createAgentTables } = require(paths.file('src/main/agents/schema.ts'));
const { Waits, TICK_MS } = require(paths.file('src/main/agents/wait-until.ts'));

const NOW = Date.UTC(2027, 0, 4, 10);
const HOUR = 3_600_000;
const iso = (at) => new Date(at).toISOString();

function rig(more = {}) {
  const database = memoryDatabase();
  createAgentTables(database);
  database.exec('CREATE TABLE activity_usage (sessionId TEXT, day TEXT, input INTEGER, output INTEGER, cacheWrite INTEGER, costUsd REAL)');
  const settings = new Map();
  const h = {
    sessions: { s: { name: 'Fix the cart', projectId: 'p', cli: 'claude', account: 'work' } },
    state: 'idle',
    typed: [],
    resumed: [],
    resumeAnswer: {},
    usage: { sessionPercent: 100, weekPercent: 10, resetsAt: iso(NOW + HOUR) },
    usageAsked: [],
    pull: { number: 7, folder: '/repo' },
    kept: [],
    cancelled: [],
    changes: [],
    changeAnswer: null,
    database,
    ...more,
  };
  let id = 0;
  h.waits = new Waits({ db: database, probes: {}, wake: () => {}, changed: () => {}, now: () => NOW, newId: () => `w${++id}`, log: console });
  const profile = (agent) => (agent === 'a' ? { id: 'a', name: 'Fixer' } : null);
  h.handlers = unattendedHandlers({
    db: { database, getSetting: (key) => settings.get(key), setSetting: (key, value) => settings.set(key, value) },
    waits: h.waits,
    night: {
      list: () => [{ id: 'n', projectId: 'p', text: 'T', profileId: 'a', status: 'queued' }],
      change: (item, change) => {
        h.changes.push([item, change]);
        return h.changeAnswer;
      },
      cancel: (item) => {
        h.cancelled.push(item);
        return item === 'n' ? null : 'It has started already, or it is gone.';
      },
    },
    nightApp: { profile, projects: () => [{ id: 'p', name: 'Fernwood Shop' }], repositories: () => [], now: () => NOW },
    sessions: {
      session: (sessionId) => h.sessions[sessionId] ?? null,
      state: () => h.state,
      type: (sessionId, line) => h.typed.push([sessionId, line]),
      resume: async (sessionId, line) => {
        h.resumed.push([sessionId, line]);
        return h.resumeAnswer;
      },
    },
    usage: async (...args) => {
      h.usageAsked.push(args);
      return h.usage;
    },
    sent: {
      pull: (sessionId, url) => (url === 'https://example.invalid/pr/7' ? h.pull : null),
      checks: async () => ({ checks: [{ bucket: 'fail', name: 'unit' }] }),
      conversation: async () => ({ timeline: { items: [{ author: 'ana', body: 'key=hunter2' }] } }),
      keep: (text) => {
        h.kept.push(text);
        return '/private/file.md';
      },
      mask: (text) => text.replace('hunter2', '***'),
    },
    morning: () => [{ kind: 'done', text: 'x', sessionId: null }],
    now: () => NOW,
  });
  return h;
}

test('Continue at is offered only when the 5-hour window is full, the week is not, and the reset is to come', async () => {
  const h = rig();
  assert.deepEqual(await h.handlers.getContinueAt('s'), { resetsAt: NOW + HOUR, waitId: null });
  assert.deepEqual(h.usageAsked[0], ['claude', 'p', 'work'], "the session's own account is read");
  const cases = [
    { sessionPercent: 99, weekPercent: 10, resetsAt: iso(NOW + HOUR) },
    { sessionPercent: null, weekPercent: null, resetsAt: iso(NOW + HOUR) },
    { sessionPercent: 100, weekPercent: 100, resetsAt: iso(NOW + HOUR) },
    { sessionPercent: 100, weekPercent: null, resetsAt: null },
    { sessionPercent: 100, weekPercent: null, resetsAt: iso(NOW - 1) },
    { sessionPercent: 100, weekPercent: null, resetsAt: 'later' },
  ];
  for (const usage of cases) {
    h.usage = usage;
    assert.equal((await h.handlers.getContinueAt('s')).resetsAt, null, JSON.stringify(usage));
    assert.deepEqual(await h.handlers.continueAtReset('s'), { error: 'The limit is not full, or the time it resets is not known.' });
  }
  h.usageAsked.length = 0;
  assert.equal((await h.handlers.getContinueAt(5)).resetsAt, null, 'no such session, nothing is read');
  assert.equal(h.usageAsked.length, 0);
});

test('Continue at waits until a minute after the reset, once for a session, and is found again', async () => {
  const h = rig();
  const at = NOW + HOUR + 60_000;
  assert.deepEqual(await h.handlers.continueAtReset('s'), { ok: true, at });
  assert.deepEqual(await h.handlers.continueAtReset('s'), { ok: true, at });
  const [wait] = h.waits.list();
  assert.deepEqual([h.waits.list().length, wait.sessionId, wait.projectId, wait.spec, wait.expiresAt], [1, 's', 'p', { kind: 'continue', at }, at + HOUR]);
  assert.equal((await h.handlers.getContinueAt('s')).waitId, wait.id);
  assert.ok(TICK_MS < HOUR);
});

test('Continue at says why it cannot be kept when too many sessions wait', async () => {
  const h = rig();
  for (let i = 0; i < 30; i += 1) h.waits.add(`other-${i}`, null, { spec: { kind: 'time', at: NOW + 1 }, lasts: 1 });
  assert.match((await h.handlers.continueAtReset('s')).error, /Too many sessions wait already/);
});

test('the waits are shown with the name of their session, or the start of its id, and can be cancelled once', () => {
  const h = rig();
  h.waits.add('s', 'p', { spec: { kind: 'session', sessionId: 'z' }, lasts: 5 });
  h.waits.add('0123456789', null, { spec: { kind: 'time', at: NOW }, lasts: 5 });
  const { waits, night } = h.handlers.getUnattendedState();
  assert.deepEqual(
    waits.map((wait) => [wait.session, wait.kind, wait.expiresAt - wait.createdAt]),
    [
      ['Fix the cart', 'session', 5],
      ['01234567', 'time', 5],
    ],
  );
  assert.equal(waits[0].text, 'for session z to finish');
  assert.deepEqual([night[0].project, night[0].agent], ['Fernwood Shop', 'Fixer']);
  assert.deepEqual(h.handlers.cancelSessionWait('w1'), { ok: true });
  assert.deepEqual(h.handlers.cancelSessionWait('w1'), { error: 'This wait is over already.' });
  assert.equal(waitView({ sessions: { session: () => ({ name: 'N' }) } }, h.waits.list()[0]).session, 'N');
});

test('Send back writes the failed checks in a private file, with secrets masked, and types only the path', async () => {
  const h = rig();
  assert.deepEqual(await h.handlers.sendBackPullRequest('s', 'https://example.invalid/pr/7'), { ok: true });
  assert.equal(h.kept.length, 1);
  assert.ok(h.kept[0].includes('> unit') && h.kept[0].includes('> ana: key=***') && !h.kept[0].includes('hunter2'));
  assert.deepEqual(h.typed, [['s', 'axiboard: the checks of pull request #7 failed. Read the file /private/file.md and fix them; do not push.']]);
  h.state = 'ended';
  assert.deepEqual(await h.handlers.sendBackPullRequest('s', 'https://example.invalid/pr/7'), { ok: true });
  assert.equal(h.resumed.length, 1);
  h.resumeAnswer = { error: 'The folder is gone.' };
  assert.deepEqual(await h.handlers.sendBackPullRequest('s', 'https://example.invalid/pr/7'), { error: 'The folder is gone.' });
});

test('a pull request that is not linked to the session reads and writes nothing', async () => {
  const h = rig();
  for (const url of ['https://example.invalid/pr/8', undefined]) {
    assert.deepEqual(await h.handlers.sendBackPullRequest('s', url), { error: 'This pull request is not linked to the session, or its folder is gone.' });
  }
  assert.deepEqual([h.kept, h.typed, h.resumed], [[], [], []]);
});

test('a queued item is changed only by the values a window may send, to an agent that is there', () => {
  const h = rig();
  assert.deepEqual(h.handlers.changeNightItem('n', { startAt: 5, until: 9, profileId: 'a', status: 'review' }), { ok: true });
  assert.deepEqual(h.changes, [['n', { profileId: 'a', startAt: 5, until: 9 }]]);
  assert.deepEqual(h.handlers.changeNightItem('n', { profileId: 'gone' }), { error: 'The agent was deleted.' });
  h.changeAnswer = 'The end must be after the start.';
  assert.deepEqual(h.handlers.changeNightItem('n', {}), { error: 'The end must be after the start.' });
  assert.deepEqual(h.handlers.cancelNightItem('n'), { ok: true });
  assert.deepEqual(h.handlers.cancelNightItem(3), { error: 'It has started already, or it is gone.' });
  assert.deepEqual(h.cancelled, ['n', '']);
  assert.deepEqual(nightChangeOf({ startAt: 1.5, until: '3', profileId: 7 }), {});
});

test('what can be handed over and the hand over are refused for a project with no repository', () => {
  const h = rig();
  assert.match(h.handlers.getHandOverChoices('p').error, /no repository/);
  assert.match(h.handlers.handOverTonight(null).error, /Choose what to hand over/);
});

test('settings, usage and the weekly limit of an agent', () => {
  const h = rig();
  assert.equal(h.handlers.saveUnattendedSettings({ reserveDay: 20 }).reserveDay, 20);
  assert.equal(h.handlers.getUnattendedSettings().reserveDay, 20);
  assert.equal(h.handlers.getAgentUsage('a').tokens, 0);
  assert.deepEqual(h.handlers.getAgentUsage('gone'), { error: 'The agent was deleted.' });
  assert.deepEqual(h.handlers.setAgentWeeklyLimit('a', 100), { ok: true });
  assert.equal(h.handlers.getAgentUsage('a').weeklyTokens, 100);
  for (const [agent, tokens] of [
    ['a', -5],
    ['gone', 5],
  ]) {
    assert.deepEqual(h.handlers.setAgentWeeklyLimit(agent, tokens), { error: 'That is not a number of tokens.' });
  }
  assert.equal(h.handlers.getMorningSummary().length, 1);
});

test('each call of a window has its channel; one that throws answers the error and is logged', async () => {
  const ipc = fakeIpc();
  const logged = [];
  const h = rig();
  registerUnattended(ipc.ipcMain, h.handlers, { error: (...args) => logged.push(args[0]) });
  assert.equal(ipc.handlers.size, 14);
  assert.equal((await ipc.invoke('get-unattended-settings')).reserveDay, 0);
  assert.deepEqual(await ipc.invoke('cancel-session-wait', 'none'), { error: 'This wait is over already.' });
  h.database.exec('DROP TABLE agent_waits');
  assert.match((await ipc.invoke('get-unattended-state')).error, /agent_waits/);
  assert.deepEqual(logged, ['[unattended] get-unattended-state failed']);
});

test('a session that goes away while its usage is read is still waited for, with no project', async () => {
  const h = rig();
  const usage = { sessionPercent: 100, weekPercent: 10, resetsAt: iso(NOW + HOUR) };
  Object.defineProperty(h, 'usage', {
    get() {
      delete h.sessions.s;
      return usage;
    },
  });
  assert.equal((await h.handlers.continueAtReset('s')).ok, true);
  assert.equal(h.waits.list()[0].projectId, null);
});
