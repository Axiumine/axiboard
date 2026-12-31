// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The quota reserve (src/main/agents/quota-reserve.ts): when work that starts by itself waits, by day and by night, what
// it does when the usage cannot be read, and the agent's limit of the week before it.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { quotaReserve, reserveHold, isNight } = require(paths.file('src/main/agents/quota-reserve.ts'));
const { UNATTENDED_DEFAULTS } = require(paths.file('src/main/agents/unattended-settings.ts'));

const at = (hour, minute = 0, day = 4) => new Date(2027, 0, day, hour, minute);
const settings = (more = {}) => ({ ...UNATTENDED_DEFAULTS, reserveDay: 50, reserveNight: 90, ...more });
const read = (sessionPercent, weekPercent, more = {}) => ({ sessionPercent, weekPercent, resetsAt: null, ...more });

function connected({ set = settings(), now = at(12), usage = read(0, 0), agentOver = () => null } = {}) {
  const h = { now, set, usage, asked: [], warned: [] };
  quotaReserve.connect({
    settings: () => h.set,
    usage: async (cli, projectId, who) => {
      h.asked.push([cli, projectId, who]);
      if (h.usage instanceof Error) throw h.usage;
      return h.usage;
    },
    now: () => h.now,
    agentOver,
    warn: (text) => h.warned.push(text),
  });
  return h;
}

test('before the app connects it, nothing is held and there is nothing to read', async () => {
  assert.equal(quotaReserve.isOn(), false);
  assert.equal(quotaReserve.judge(read(100, 100)), null);
  assert.equal(quotaReserve.agentHeld('a'), null);
  assert.equal(await quotaReserve.held('claude', 'p'), null);
  assert.equal(quotaReserve.holdStart({ cli: 'claude', projectId: 'p', agentId: 'a' }), null);
  assert.deepEqual(quotaReserve.settings(), UNATTENDED_DEFAULTS);
});

test('a night that goes over midnight holds from its evening to its morning', () => {
  const night = settings({ nightFrom: '22:00', nightTo: '07:00' });
  const got = [at(21, 59), at(22), at(0), at(6, 59), at(7), at(12)].map((now) => isNight(night, now));
  assert.deepEqual(got, [false, true, true, true, false, false]);
  const daytime = settings({ nightFrom: '01:00', nightTo: '05:00' });
  assert.deepEqual(
    [at(0, 59), at(1), at(4, 59), at(5)].map((now) => isNight(daytime, now)),
    [false, true, true, false],
  );
  assert.equal(isNight(settings({ nightFrom: '03:00', nightTo: '03:00' }), at(3)), false, 'an empty night');
});

test('the reserve of the day and that of the night stop at their own percent, on either window', () => {
  const set = settings();
  assert.equal(reserveHold(read(49.4, 10), set, at(12)), null);
  assert.equal(reserveHold(read(50, 10), set, at(12)), 'Quota reserve: 50% of the 5-hour limit is used, and by day automatic work stops at 50%.');
  assert.equal(reserveHold(read(10, 61.4), set, at(12)), 'Quota reserve: 61% of the weekly limit is used, and by day automatic work stops at 50%.');
  assert.equal(reserveHold(read(60, 60), set, at(23)), null, 'the night allows more');
  assert.equal(reserveHold(read(null, 95), set, at(23)), 'Quota reserve: 95% of the weekly limit is used, and at night automatic work stops at 90%.');
});

test('a reserve of 0 is off, for the hours it is set for', () => {
  assert.equal(reserveHold(read(100, 100), settings({ reserveDay: 0 }), at(12)), null);
  const h = connected({ set: settings({ reserveDay: 0 }) });
  assert.equal(quotaReserve.isOn(), false);
  h.now = at(23);
  assert.equal(quotaReserve.isOn(), true);
});

test('an unreadable usage holds or lets start as the user chose; a usage that cannot be measured never holds', () => {
  const hold = settings({ unread: 'hold' });
  assert.match(reserveHold(read(null, null), hold, at(12)), /^Quota reserve: the usage could not be read/);
  assert.equal(reserveHold(read(null, null), settings(), at(12)), null);
  assert.equal(reserveHold(read(null, null, { unmeasurable: true }), hold, at(12)), null);
});

test('a start that nobody asked for reads the usage of the account it would use', async () => {
  const h = connected({ usage: read(80, 0) });
  assert.match(await quotaReserve.held('codex', 'p', { agentId: 'a', account: 'work' }), /80% of the 5-hour limit/);
  assert.deepEqual(h.asked, [['codex', 'p', { agentId: 'a', account: 'work' }]]);
  assert.match(await quotaReserve.holdStart({ cli: 'claude', projectId: null, agentId: null, account: 'x', bySession: true }), /80%/);
  assert.deepEqual(h.asked[1], ['claude', null, { agentId: undefined, account: 'x', bySession: true }]);
  h.set = settings({ reserveDay: 0 });
  assert.equal(quotaReserve.holdStart({ cli: 'claude', projectId: 'p' }), null, 'nothing to wait for');
  assert.equal(await quotaReserve.held('claude', 'p'), null);
  assert.equal(h.asked.length, 2);
});

test('an agent over its week is held before the usage is read, reserve or not', async () => {
  const h = connected({ set: settings({ reserveDay: 0 }), agentOver: (id) => (id === 'a' ? 'A is over.' : null) });
  assert.equal(await quotaReserve.holdStart({ cli: 'claude', projectId: 'p', agentId: 'a' }), 'A is over.');
  assert.equal(quotaReserve.holdStart({ cli: 'claude', projectId: 'p', agentId: 'b' }), null);
  assert.equal(quotaReserve.agentHeld(undefined), null);
  assert.deepEqual(h.asked, []);
});

test('a read that fails is an unreadable usage: said once a day when the work starts anyway', async () => {
  const h = connected({ usage: new Error('offline') });
  assert.equal(await quotaReserve.held('claude', 'p'), null);
  assert.equal(await quotaReserve.held('claude', 'p'), null);
  assert.equal(h.warned.length, 1);
  h.now = at(12, 0, 5);
  await quotaReserve.held('claude', 'p');
  assert.equal(h.warned.length, 2);
  h.set = settings({ unread: 'hold' });
  assert.match(await quotaReserve.held('claude', 'p'), /could not be read/);
  h.usage = read(null, null, { unmeasurable: true });
  assert.equal(await quotaReserve.held('opencode', 'p'), null);
  assert.equal(h.warned.length, 2, 'what cannot be measured is not said');
});

test('the gate of the factory is paused by the reserve, and a gate already paused keeps its reason', () => {
  connected();
  const view = { sessionPercent: 70, weekPercent: 0, pausedBy: null };
  assert.deepEqual(quotaReserve.heldView(view), { ...view, pausedBy: 'quota' });
  assert.equal(quotaReserve.heldView({ ...view, sessionPercent: 1 }).pausedBy, null);
  assert.equal(quotaReserve.heldView({ ...view, pausedBy: 'unreadable' }).pausedBy, 'unreadable');
  assert.equal(quotaReserve.settings().reserveDay, 50);
});
