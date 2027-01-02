// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The alerts, the computer's notifications and the notification centre put together
// (app/session-alert-wiring.ts), with windows and sessions that are not real.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { harness, ATTENTION_DELAY_MS, aWindow } = require('./helpers/session-alert-wiring-world');
const { readClientNames } = require(paths.file('src/main/external/client-id'));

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

test('the question of an app outside Axiboard has its name, and opens the main window, where it is', (t) => {
  t.after(() => readClientNames(() => null));
  readClientNames(() => 'Claude web');
  const h = harness(t);
  h.state.rows['client:c1'] = null;
  h.emit('client-question', 'client:c1', 'Waits for your answer: Start a Claude session');
  h.tick(ATTENTION_DELAY_MS);
  assert.deepEqual([h.popups[0].title, h.popups[0].body], ['Claude web', 'Waits for your answer: Start a Claude session']);
  const [item] = h.unread();
  h.did.length = 0;
  h.popups[0].click();
  assert.equal(h.did[0], 'show the main window');
  h.did.length = 0;
  h.centre.open(item.id);
  assert.equal(h.did[0], 'show the main window');
});

test('what the voice asks has its name on the phones, once nobody is at the computer', (t) => {
  const h = harness(t);
  h.state.rows['user:voice'] = null;
  h.state.idle = 'idle';
  h.emit('client-question', 'user:voice', 'Waits for your answer: Start a Claude session');
  h.tick(ATTENTION_DELAY_MS);
  const [, alert] = h.heard.find(([channel]) => channel === 'session-alert');
  assert.deepEqual([alert.title, alert.body, h.popups.length, h.unread().length], ['Voice', 'Waits for your answer: Start a Claude session', 0, 0]);
});

test('a session that finishes while nobody looks is shown, sent and kept', async (t) => {
  const h = harness(t);
  await h.finish('a');
  assert.deepEqual([h.popups[0].title, h.popups[0].body], ['Session a', 'Finished and is waiting for you']);
  assert.deepEqual(
    h.unread().map((i) => [i.sessionId, i.title, i.project, i.kind]),
    [['a', 'Session a', 'Shop', 'finished']],
  );
  assert.ok(h.heard.some(([channel]) => channel === 'session-alert'));
  assert.ok(h.heard.some(([channel]) => channel === 'notifications-changed'));
});

test('a session set aside until later is told of at its date, with its name and project', (t) => {
  const h = harness(t);
  assert.deepEqual(h.ask('set-session-later', 'a', { until: new Date(60_000).toISOString(), note: 'after the release' }), { ok: true });
  h.tick(60_000);
  assert.deepEqual(
    h.unread().map((item) => [item.title, item.project, item.kind, item.body]),
    [['Session a', 'Shop', 'attention', 'Back from Later: after the release']],
  );
  h.popups[0].click();
  assert.deepEqual(h.did, ['show the main window', ...(process.platform === 'darwin' ? ['focus the app'] : [])]);
});

test('a session at work that has been quiet for long is shown and told of, unless Settings say no', (t) => {
  const h = harness(t);
  h.state.live.a = { _cliBusy: true };
  h.state.rows.a = { sessionId: 'a', summary: 'Session a', projectPath: '/shop' };
  h.emit('cli-busy-state', 'a', true);
  // A minute at a time: a longer gap is a computer that slept.
  for (let minute = 0; minute < 30; minute++) h.tick(60_000);
  assert.deepEqual(
    h.heard.filter(([channel]) => channel === 'session-quiet').map(([, id, quiet]) => [id, quiet.since]),
    [['a', 0]],
  );
  assert.deepEqual(
    h.unread().map((item) => [item.title, item.kind, item.body]),
    [['Session a', 'attention', 'Working, but quiet for 30m']],
  );
  h.state.settings = { ...h.state.settings, quietSessions: false };
  h.tick(60_000);
  assert.deepEqual(h.heard.filter(([channel]) => channel === 'session-quiet').at(-1), ['session-quiet', 'a', null]);
  assert.equal(h.popups[0].closed, true);
});

test("what Settings turns off: the computer's own, or a kind altogether", async (t) => {
  const h = harness(t, { settings: { desktopNotifications: false, notifyAttention: false } });
  await h.finish('a');
  assert.equal(h.popups.length, 0);
  assert.equal(h.unread().length, 1, 'the list has it all the same');
  h.emit('terminal-notification', 'b', 'Allow Bash?', 'attention');
  h.tick(ATTENTION_DELAY_MS);
  assert.equal(h.unread().length, 1);
  h.state.settings = { ...h.state.settings, notifyAttention: true, notifyFinished: false };
  await h.finish('c');
  assert.equal(h.unread().length, 1);
});

test('its window coming to the front reads it', async (t) => {
  const h = harness(t);
  await h.finish('a');
  h.state.focused = h.state.main;
  h.state.front = 'a';
  h.listeners['browser-window-focus']();
  assert.equal(h.unread().length, 0);
  assert.equal(h.popups[0].closed, true);
});

for (const platform of ['darwin', 'linux']) {
  test(`a click on the system notification opens the session where it is, and reads it (${platform})`, async (t) => {
    const real = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { ...real, value: platform });
    t.after(() => Object.defineProperty(process, 'platform', real));
    const h = harness(t);
    await h.finish('a');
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

test("an agent's notification pops up unless the session is in front, here or on a phone", (t) => {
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

test('the list in a window of its own hears the changes', async (t) => {
  const h = harness(t);
  h.state.list = aWindow();
  await h.finish('a');
  assert.deepEqual(h.state.list.sent, [['notifications-changed', { unread: 1, read: 0, archived: 0 }]]);
  h.state.list.destroyed = true;
  await h.finish('b');
  assert.equal(h.state.list.sent.length, 1);
});

test('a click on a notification about an agent asks the main window for its page', (t) => {
  const h = harness(t);
  const { id } = h.notifications.send('', { kind: 'agent', title: 'The trial is over', body: '', agent: 'agent-1' });
  assert.deepEqual(h.notifications.open(id), { opened: true });
  assert.deepEqual(h.state.main.sent, [['open-agent-page', 'agent-1']]);
  assert.ok(h.did.includes('show the main window'));
});
