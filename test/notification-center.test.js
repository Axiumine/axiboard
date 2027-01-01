// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre in the main process (notification-center.ts): what it
// keeps, what agents may send, what the user may do with it, and who hears of it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { NotificationCenter, NotificationStore, MAX_UNREAD_SENT } = require(paths.file('notification-center'));

const DAY = 24 * 60 * 60 * 1000;

function harness({ settings = {}, looking = new Set(), gone = new Set(), openSetup } = {}) {
  const state = { clock: 1000, settings: { notifyAgents: true, agentTextComputer: true, agentTextPhone: true, notificationsArchiveDays: 0, notificationsDeleteDays: 0, ...settings } };
  const events = [];
  const shown = new Map();
  const standing = new Set();
  const readAlerts = [];
  const openedSessions = [];
  const store = new NotificationStore(memoryDatabase());
  const centre = new NotificationCenter({
    store,
    emit: (...event) => events.push(event),
    settings: () => state.settings,
    about: (id) => ({ session: id === 'untitled' ? '' : `Session ${id}`, project: id === 'loose' ? null : 'Shop' }),
    isSeen: (id) => looking.has(id),
    show: (alert, click) => {
      shown.set(alert.key, { ...alert, click });
    },
    close: (key) => shown.delete(key),
    alerts: {
      standing: () => [...standing],
      read: (id) => {
        standing.delete(id);
        readAlerts.push(id);
      },
    },
    openSession: (id) => !gone.has(id) && openedSessions.push(id) > 0,
    now: () => state.clock,
    ...(openSetup ? { openSetup } : {}),
  });
  /** As session-alerts.ts says one. */
  const raise = (id, extra = {}) => {
    standing.add(id);
    centre.record({ sessionId: id, kind: 'finished', title: `Session ${id}`, body: 'Finished', at: state.clock, ...extra });
  };
  const counts = () => events.filter(([channel]) => channel === 'notifications-changed').map(([, value]) => value);
  const toPhones = () => events.filter(([channel]) => channel === 'session-alert').map(([, alert]) => alert);
  const unread = () => centre.page('unread').items;
  return { centre, store, state, events, shown, standing, readAlerts, openedSessions, raise, counts, toPhones, unread };
}

test("a session's alert is kept, and every window and phone hears the new counts", () => {
  const h = harness();
  h.raise('a');
  assert.deepEqual(
    h.unread().map((i) => [i.sessionId, i.kind, i.title, i.session, i.project, i.lastAt]),
    [['a', 'finished', 'Session a', 'Session a', 'Shop', 1000]],
  );
  assert.deepEqual(h.counts(), [{ unread: 1, read: 0, archived: 0 }]);
  assert.equal(h.toPhones().length, 0, 'session-alerts.ts told them already');
});

test('a change to review is kept with it', () => {
  const h = harness();
  h.raise('a', { kind: 'attention', diffId: 'd1' });
  assert.equal(h.unread()[0].diffId, 'd1');
});

test('what an agent sends is kept, shown here and sent to the phones', () => {
  const h = harness();
  const { id } = h.centre.send('a', { kind: 'agent', title: 'Tests pass', body: 'All 120 of them' });
  const [item] = h.unread();
  assert.deepEqual([item.id, item.kind, item.title, item.body, item.session], [id, 'agent', 'Tests pass', 'All 120 of them', 'Session a']);
  const popup = h.shown.get(`notification:${id}`);
  assert.deepEqual([popup.title, popup.body, popup.sessionId], ['Tests pass', 'All 120 of them', 'a']);
  // Phones from before the notification centre know 'attention' and show it.
  assert.deepEqual(h.toPhones(), [{ sessionId: 'a', kind: 'attention', title: 'Tests pass', body: 'All 120 of them', at: 1000, notificationId: id }]);
});

test('one without a message says which session it is from', () => {
  const h = harness();
  h.centre.send('a', { kind: 'agent', title: 'Tests pass', body: '' });
  assert.equal([...h.shown.values()][0].body, 'Session a');
  assert.equal(h.unread()[0].body, '');
  h.centre.send('untitled', { kind: 'agent', title: 'Tests pass', body: '' });
  assert.equal(h.unread()[0].session, 'A session');
});

test("one of Axiboard's own, about no session, names none", () => {
  const h = harness();
  h.centre.send('', { kind: 'agent', title: 'Quota reserve', body: 'Held' });
  h.centre.send('', { kind: 'agent', title: 'Since yesterday', body: '' }, { always: true });
  assert.deepEqual(
    h.unread().map((item) => [item.title, item.session]),
    [
      ['Since yesterday', ''],
      ['Quota reserve', ''],
    ],
  );
});

test('with the session in front it is kept, and nothing pops up', () => {
  const h = harness({ looking: new Set(['a']) });
  h.centre.send('a', { kind: 'agent', title: 'Tests pass', body: '' });
  assert.equal(h.unread().length, 1);
  assert.deepEqual([h.shown.size, h.toPhones()], [0, []]);
});

test('turned off, or with too many to read, the agent is told why', () => {
  const off = harness({ settings: { notifyAgents: false } });
  assert.match(off.centre.send('a', { kind: 'agent', title: 'T', body: '' }).error, /turned off/);
  assert.deepEqual([off.unread(), off.events], [[], []]);

  const h = harness();
  for (let i = 0; i < MAX_UNREAD_SENT; i++) assert.ok(h.centre.send('a', { kind: 'agent', title: `T${i}`, body: '' }).id);
  assert.ok(h.centre.send('a', { kind: 'agent', title: 'one more', body: '' }).error.includes(`${MAX_UNREAD_SENT} notifications`));
  assert.ok(h.centre.send('b', { kind: 'agent', title: 'T', body: '' }).id, 'another session may');
});

test('what the user must learn of is delivered even when agents are turned off or have too many to read', () => {
  const off = harness({ settings: { notifyAgents: false } });
  const { id } = off.centre.send('a', { kind: 'agent', title: 'Merging alone is on', body: '' }, { always: true });
  assert.equal(off.unread().length, 1);
  assert.equal(off.store.get(id).title, 'Merging alone is on');

  const h = harness();
  for (let i = 0; i < MAX_UNREAD_SENT; i++) h.centre.send('a', { kind: 'agent', title: `T${i}`, body: '' });
  assert.ok(h.centre.send('a', { kind: 'agent', title: 'Merged by itself', body: '' }, { always: true }).id);
  assert.ok(h.centre.send('a', { kind: 'agent', title: 'one more', body: '' }, {}).error, 'an empty choice changes nothing');
});

test('opening a session reads its own alerts, and leaves what its agent sent', () => {
  const h = harness();
  h.raise('a');
  h.centre.send('a', { kind: 'agent', title: 'Tests pass', body: '' });
  const before = h.counts().length;
  h.centre.seen('a');
  assert.deepEqual(
    h.unread().map((i) => i.kind),
    ['agent'],
  );
  assert.equal(h.shown.size, 1);
  h.centre.seen('a');
  assert.equal(h.counts().length, before + 1, 'nothing changed the second time');
  assert.deepEqual(h.centre.unreadSessions(), []);
});

test('the moves of each box, and no other', () => {
  const h = harness();
  const { id } = h.centre.send('a', { kind: 'agent', title: 'T', body: '' });
  h.centre.move([id], 'archived');
  assert.equal(h.store.get(id).box, 'unread', 'not archived before it is read');
  assert.deepEqual(h.centre.move([id], 'read'), { counts: { unread: 0, read: 1, archived: 0 } });
  h.centre.move([id], 'unread');
  assert.equal(h.store.get(id).box, 'unread');
  h.centre.move([id], 'read');
  h.centre.move([id], 'archived');
  h.centre.remove([id]);
  assert.equal(h.store.get(id), null);
});

test('one that is not archived is not deleted alone', () => {
  const h = harness();
  const { id } = h.centre.send('a', { kind: 'agent', title: 'T', body: '' });
  assert.deepEqual(h.centre.remove([id]), { counts: { unread: 1, read: 0, archived: 0 } });
});

test('a whole box at once, up to what the user had in front', () => {
  const h = harness();
  h.centre.send('a', { kind: 'agent', title: 'T1', body: '' });
  h.state.clock = 2000;
  h.centre.send('a', { kind: 'agent', title: 'T2', body: '' });
  assert.deepEqual(h.centre.moveAll('unread', 'read', 1500), { counts: { unread: 1, read: 1, archived: 0 } });
  assert.deepEqual(h.centre.moveAll('read', 'archived', 1500), { counts: { unread: 1, read: 0, archived: 1 } });
  assert.deepEqual(h.centre.removeAll('unread', 1500), { counts: { unread: 1, read: 0, archived: 1 } }, 'it came later');
  assert.deepEqual(h.centre.removeAll('unread', 2000), { counts: { unread: 0, read: 0, archived: 1 } });
});

test('all the unread ones may go straight to the archive, and are taken back from the system', () => {
  const h = harness();
  h.raise('a');
  h.centre.send('a', { kind: 'agent', title: 'T', body: '' });
  assert.deepEqual(h.centre.moveAll('unread', 'archived', 9999), { counts: { unread: 0, read: 0, archived: 2 } });
  assert.equal(h.shown.size, 0);
  assert.deepEqual(h.readAlerts, ['a']);
});

test('a move of a whole box that has no button is refused', () => {
  const h = harness();
  h.centre.send('a', { kind: 'agent', title: 'T', body: '' });
  h.centre.moveAll('unread', 'archived', 9999);
  assert.match(h.centre.moveAll('archived', 'unread', 9999).error, /cannot/);
  assert.equal(h.centre.page('archived').items.length, 1);
});

test('what is read in the list is taken back from the system and the phones', () => {
  const h = harness();
  h.raise('a');
  h.raise('b');
  const { id } = h.centre.send('a', { kind: 'agent', title: 'T', body: '' });
  h.centre.move([id], 'read');
  assert.equal(h.shown.size, 0);
  assert.deepEqual(h.readAlerts, [], "the sessions' own still stand");
  const own = h.unread().find((i) => i.sessionId === 'a');
  h.centre.move([own.id], 'read');
  assert.deepEqual(h.readAlerts, ['a']);
});

test('clicked, it is read and its session opens', () => {
  const h = harness();
  const { id } = h.centre.send('a', { kind: 'agent', title: 'T', body: '' });
  assert.deepEqual(h.centre.open(id), { opened: true });
  assert.equal(h.store.get(id).box, 'read');
  assert.deepEqual(h.openedSessions, ['a']);
  h.centre.move([id], 'archived');
  assert.deepEqual(h.centre.open(id), { opened: true });
  assert.equal(h.store.get(id).box, 'archived', 'one in the archive stays there');
  assert.deepEqual(h.centre.open(999), { opened: false });
});

test('the system notification of one does the same when clicked', () => {
  const h = harness();
  const { id } = h.centre.send('a', { kind: 'agent', title: 'T', body: '' });
  h.shown.get(`notification:${id}`).click();
  assert.equal(h.store.get(id).box, 'read');
  assert.deepEqual(h.openedSessions, ['a']);
});

test('one whose session is gone is read all the same, and says so', () => {
  const h = harness({ gone: new Set(['a']) });
  const { id } = h.centre.send('a', { kind: 'agent', title: 'T', body: '' });
  assert.deepEqual(h.centre.open(id), { opened: false });
  assert.equal(h.store.get(id).box, 'read');
});

test('they follow a session whose id changes', () => {
  const h = harness();
  h.raise('a');
  h.centre.hear('session-detected', ['a', 'b']);
  assert.equal(h.unread()[0].sessionId, 'b');
  h.centre.hear('session-forked', ['b', 'c']);
  assert.equal(h.unread()[0].sessionId, 'c');
  for (const args of [['c'], ['c', 'c'], [], ['c', '']]) h.centre.hear('session-detected', args);
  h.centre.hear('cli-busy-state', ['c', 'd']);
  assert.equal(h.unread()[0].sessionId, 'c');
});

test('old ones go after the days chosen, and nobody is told when none did', () => {
  const h = harness({ settings: { notificationsArchiveDays: 1, notificationsDeleteDays: 2 } });
  const { id } = h.centre.send('a', { kind: 'agent', title: 'T', body: '' });
  h.centre.move([id], 'read');
  const before = h.counts().length;
  h.centre.sweep();
  assert.equal(h.counts().length, before);
  h.state.clock += DAY;
  h.centre.sweep();
  assert.equal(h.store.get(id).box, 'archived');
  h.state.clock += 2 * DAY;
  h.centre.sweep();
  assert.equal(h.store.get(id), null);
  assert.equal(h.counts().length, before + 2);
});

test('a phone that is removed leaves nothing it was sent', () => {
  const h = harness();
  h.centre.receive(['phone', 'tablet'], { title: 'From Studio', body: 'Hi', summary: 'Hi', shareId: 's1' });
  h.centre.hear('remote-device-removed', [null]);
  h.centre.hear('remote-device-removed', ['phone']);
  assert.deepEqual(Object.keys(h.store.ownCounts()), ['tablet']);
  assert.equal(h.shown.size, 0, 'the computer shows only its own');
});

test('new words for an alert go to its unread line, which is not raised again', () => {
  const h = harness();
  h.raise('a', { kind: 'attention' });
  h.centre.reword({ sessionId: 'a', body: 'Red or blue?' });
  assert.deepEqual(
    h.unread().map((i) => [i.body, i.count]),
    [['Red or blue?', 1]],
  );
  h.centre.seen('a');
  h.centre.reword({ sessionId: 'a', body: 'Green?' });
  assert.equal(h.unread().length, 0);
  assert.equal(h.centre.page('read').items[0].body, 'Red or blue?');
});

test("with the agent's words off for the phones, they list the fixed sentences", () => {
  const h = harness({ settings: { agentTextPhone: false } });
  h.raise('a', { body: 'All done' });
  h.raise('b', { kind: 'attention', body: 'Red or blue?' });
  h.raise('c', { kind: 'attention', body: 'Wants to change a.ts', diffId: 'd1' });
  h.centre.send('d', { kind: 'agent', title: 'Tests pass', body: 'All green' });
  const bodies = (device) =>
    h.centre
      .page('unread', null, device)
      .items.map((i) => [i.sessionId, i.body])
      .sort();
  const fixed = [
    ['a', 'Finished and is waiting for you'],
    ['b', 'Needs your input'],
    ['c', 'Wants to change a.ts'],
    ['d', 'All green'],
  ];
  // A phone from before Send asks under no name; the computer keeps the words.
  assert.deepEqual([bodies('phone-1'), bodies(null)], [fixed, fixed]);
  assert.deepEqual(bodies(undefined), [
    ['a', 'All done'],
    ['b', 'Red or blue?'],
    ['c', 'Wants to change a.ts'],
    ['d', 'All green'],
  ]);
  h.state.settings.agentTextPhone = true;
  assert.deepEqual(bodies('phone-1'), bodies(undefined));
});

test("with the agent's words off for the computer, it lists the fixed sentences and the phones keep them", () => {
  const h = harness({ settings: { agentTextComputer: false } });
  h.raise('a', { body: 'All done' });
  const body = (device) => h.centre.page('unread', null, device).items[0].body;
  assert.deepEqual([body(undefined), body('phone-1')], ['Finished and is waiting for you', 'All done']);
});

test("a warning about a project's agent setup pops up with its session in front, when asked to", () => {
  const h = harness({ looking: new Set(['a']) });
  h.centre.send('a', { kind: 'agent', title: 'Quiet', body: '' });
  assert.equal(h.shown.size, 0);
  h.centre.send('a', { kind: 'agent', title: 'Changed', body: '', setup: 'p1' }, { always: true, evenSeen: true });
  assert.deepEqual(
    [...h.shown.values()].map((alert) => alert.title),
    ['Changed'],
  );
  assert.deepEqual(
    h.unread().map((item) => [item.title, item.setup]),
    [
      ['Changed', 'p1'],
      ['Quiet', undefined],
    ],
  );
  assert.ok(!('setup' in h.unread()[1]));
});

test('one clicked shows what changed in the setup instead of opening its session', () => {
  const asked = [];
  const h = harness({ openSetup: (id) => asked.push(id) });
  const { id } = h.centre.send('a', { kind: 'agent', title: 'Changed', body: '', setup: 'p1' });
  assert.deepEqual(h.centre.open(id), { opened: true });
  assert.deepEqual([asked, h.openedSessions, h.unread()], [['p1'], [], []]);
  const without = harness();
  const sent = without.centre.send('a', { kind: 'agent', title: 'Changed', body: '', setup: 'p1' });
  assert.deepEqual([without.centre.open(sent.id), without.openedSessions], [{ opened: true }, []]);
});

test('a notification about an agent says which one to the phones, and others say none', () => {
  const h = harness();
  h.centre.send('a', { kind: 'agent', title: 'Trials done', body: '', agent: 'a1' });
  h.centre.send('a', { kind: 'agent', title: 'Tests pass', body: '' });
  const [about, plain] = h.toPhones();
  assert.equal(about.agent, 'a1');
  assert.equal('agent' in plain, false);
  assert.equal('agent' in [...h.shown.values()][0], false, 'the computer’s own gets the words alone');
});
