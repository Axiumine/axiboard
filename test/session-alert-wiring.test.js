// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The alerts, the computer's notifications and the notification centre put together
// (app/session-alert-wiring.ts), with windows and sessions that are not real.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { createAlertCentre, SWEEP_MS } = require(paths.file('app/session-alert-wiring'));
const { NotificationCenter, NotificationStore } = require(paths.file('notification-center'));
const { FINISHED_DELAY_MS, ATTENTION_DELAY_MS } = require(paths.file('session-alerts'));

const aWindow = () => {
  const sent = [];
  return { sent, destroyed: false, isDestroyed() { return this.destroyed; }, webContents: { send: (...args) => sent.push(args) } };
};

function harness(t, { settings = {} } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const state = {
    settings: { desktopNotifications: true, notifyAttention: true, notifyFinished: true, notifyAgents: true, notificationsArchiveDays: 0, notificationsDeleteDays: 0, ...settings },
    focused: null, main: aWindow(), own: new Map(), list: undefined, front: null, phone: new Set(),
    live: {}, rows: {}, meta: {},
  };
  const sinks = [];
  const heard = [];
  const did = [];
  const popups = [];
  const listeners = {};
  class Notification {
    static isSupported() { return true; }
    constructor(options) { Object.assign(this, options, { on: (name, fn) => { this[name] = fn; }, show() {}, close: () => { this.closed = true; } }); popups.push(this); }
  }
  const emit = (channel, ...args) => { heard.push([channel, ...args]); for (const sink of sinks) sink(channel, args); };
  const store = new NotificationStore(memoryDatabase());
  const centre = createAlertCentre({
    app: { on: (name, fn) => { listeners[name] = fn; }, focus: () => did.push('focus the app') },
    Notification, powerMonitor: { getSystemIdleState: () => 'active' }, emit, addSink: sink => sinks.push(sink), log: { warn() {} }, createCenter: deps => new NotificationCenter({ ...deps, store }),
    settings: () => state.settings,
    windows: {
      focused: () => state.focused, main: () => state.main, ofSession: id => state.own.get(id), ofNotifications: () => state.list, openNotifications: () => did.push('open the list'),
      bringForward: () => did.push('bring its window'), showMain: () => did.push('show the main window'), createMain: () => did.push('make the main window'),
    },
    sessions: {
      front: () => state.front, onPhone: id => state.phone.has(id),
      live: id => state.live[id], row: id => (id in state.rows ? state.rows[id] : { summary: `Session ${id}`, projectPath: '/shop' }), meta: id => state.meta[id],
    },
    projects: { byId: id => (id === 'p1' ? { name: 'Filed' } : null), ofFolder: folder => (folder === '/shop' ? { name: 'Shop' } : null) },
  });
  const finish = (id) => { emit('cli-busy-state', id, true); emit('cli-busy-state', id, false); t.mock.timers.tick(FINISHED_DELAY_MS); };
  const unread = () => centre.notifications.page('unread').items;
  return { ...centre, state, store, heard, did, popups, listeners, emit, finish, unread, tick: ms => t.mock.timers.tick(ms) };
}

test('a notification has the name of its session and project as the lists show them', (t) => {
  const h = harness(t);
  const said = (id) => {
    const sent = h.notifications.send(id, { kind: 'agent', title: 'Tests pass', body: '' });
    const { session, project } = h.store.get(sent.id);
    return [session, project];
  };
  h.state.meta.named = { name: ' <b>Fix</b>\n  the   build ', projectId: 'p1' };
  h.state.rows.titled = { aiTitle: 'x'.repeat(200), summary: 'no', projectPath: '/elsewhere' };
  h.state.rows.new = null;
  h.state.live.new = { _cliTitle: 'Just started', projectPath: '/shop' };
  h.state.rows.nameless = {};
  h.state.meta.lost = { projectId: 'gone' };
  assert.deepEqual(said('named'), ['Fix the build', 'Filed']);
  assert.deepEqual(said('titled'), ['x'.repeat(80), null]);
  assert.deepEqual(said('new'), ['Just started', 'Shop']);
  assert.deepEqual(said('nameless'), ['A session', null]);
  assert.deepEqual(said('lost'), ['Session lost', null]);
});

test('a session that finishes while nobody looks is shown, sent and kept', (t) => {
  const h = harness(t);
  h.finish('a');
  assert.deepEqual([h.popups[0].title, h.popups[0].body], ['Session a', 'Finished and is waiting for you']);
  assert.deepEqual(h.unread().map(i => [i.sessionId, i.title, i.project, i.kind]), [['a', 'Session a', 'Shop', 'finished']]);
  assert.ok(h.heard.some(([channel]) => channel === 'session-alert'));
  assert.ok(h.heard.some(([channel]) => channel === 'notifications-changed'));
});

test('what Settings turns off: the computer\'s own, or a kind altogether', (t) => {
  const h = harness(t, { settings: { desktopNotifications: false, notifyAttention: false } });
  h.finish('a');
  assert.equal(h.popups.length, 0);
  assert.equal(h.unread().length, 1, 'the list has it all the same');
  h.emit('terminal-notification', 'b', 'Allow Bash?', 'attention');
  h.tick(ATTENTION_DELAY_MS);
  assert.equal(h.unread().length, 1);
  h.state.settings = { ...h.state.settings, notifyAttention: true, notifyFinished: false };
  h.finish('c');
  assert.equal(h.unread().length, 1);
});

test('its window coming to the front reads it', (t) => {
  const h = harness(t);
  h.finish('a');
  h.state.focused = h.state.main;
  h.state.front = 'a';
  h.listeners['browser-window-focus']();
  assert.equal(h.unread().length, 0);
  assert.equal(h.popups[0].closed, true);
});

for (const platform of ['darwin', 'linux']) {
  test(`a click on the system notification opens the session where it is, and reads it (${platform})`, (t) => {
    const real = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { ...real, value: platform });
    t.after(() => Object.defineProperty(process, 'platform', real));
    const h = harness(t);
    h.finish('a');
    h.popups[0].click();
    assert.deepEqual(h.state.main.sent, [['open-session-alert', 'a']]);
    assert.ok(h.did.includes('show the main window'));
    assert.equal(h.did.includes('focus the app'), platform === 'darwin');
    assert.equal(h.unread().length, 0);
  });
}

test('the session may be in a window of its own, or the main window closed', (t) => {
  const h = harness(t);
  h.state.own.set('a', aWindow());
  const { id } = h.notifications.send('a', { kind: 'agent', title: 'Tests pass', body: '' });
  assert.deepEqual(h.notifications.open(id), { opened: true });
  assert.deepEqual(h.did, ['bring its window']);
  h.state.own.clear();
  h.state.main.destroyed = true;
  h.notifications.open(id);
  h.state.main = null;
  h.notifications.open(id);
  assert.deepEqual(h.did.slice(1), ['make the main window', 'make the main window']);
});

test('one whose session Axiboard has no more opens nothing', (t) => {
  const h = harness(t);
  h.state.rows.a = null;
  const { id } = h.notifications.send('a', { kind: 'agent', title: 'Tests pass', body: '' });
  assert.deepEqual(h.notifications.open(id), { opened: false });
  assert.deepEqual(h.did, []);
});

test('an agent\'s notification pops up unless the session is in front, here or on a phone', (t) => {
  const h = harness(t);
  const send = () => h.notifications.send('a', { kind: 'agent', title: 'Tests pass', body: '' });
  send();
  h.state.phone.add('a');
  send();
  h.state.phone.clear();
  h.state.focused = h.state.main;
  h.state.front = 'a';
  send();
  assert.equal(h.popups.length, 1);
  assert.equal(h.unread().length, 3);
});

test('it stays to be read while its session goes on working', (t) => {
  const h = harness(t);
  h.emit('cli-busy-state', 'a', true);
  h.notifications.send('a', { kind: 'agent', title: 'Tests pass', body: '' });
  h.emit('cli-busy-state', 'a', false);
  h.emit('cli-busy-state', 'a', true);
  h.sessionAlerts.opened('a');
  assert.equal(h.unread().length, 1);
  assert.notEqual(h.popups[0].closed, true);
});

test('the list in a window of its own hears the changes', (t) => {
  const h = harness(t);
  h.state.list = aWindow();
  h.finish('a');
  assert.deepEqual(h.state.list.sent, [['notifications-changed', { unread: 1, read: 0, archived: 0 }]]);
  h.state.list.destroyed = true;
  h.finish('b');
  assert.equal(h.state.list.sent.length, 1);
});

test('read in the list, it is taken back from the system and the phones', (t) => {
  const h = harness(t);
  h.finish('a');
  h.notifications.move([h.unread()[0].id], 'read');
  assert.equal(h.popups[0].closed, true);
  assert.deepEqual(h.heard.filter(([channel]) => channel === 'session-alert-cleared'), [['session-alert-cleared', 'a']]);
});

test('once a day what is too old goes', (t) => {
  const h = harness(t, { settings: { notificationsArchiveDays: 1 } });
  h.finish('a');
  h.sessionAlerts.opened('a');
  h.tick(2 * SWEEP_MS);
  assert.equal(h.notifications.page('archived').items.length, 1);
});

test('a click on what another device sent opens the list', (t) => {
  const h = harness(t);
  h.notifications.receive(['desktop'], { title: 'From Phone', body: 'Hi', summary: 'Hi', shareId: 's1' });
  h.popups[0].click();
  assert.deepEqual(h.did, ['open the list']);
  assert.equal(h.unread().length, 1);
});
