// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The alerts, the computer's notifications and the notification centre put together
// (app/session-alert-wiring.ts), with windows and sessions that are not real.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { ActivityStore } = require(paths.file('activity/store'));
const { GAP_MS } = require(paths.file('agent-setup/service'));
const { createAlertCentre, SWEEP_MS } = require(paths.file('app/session-alert-wiring'));
const { readClientNames } = require(paths.file('src/main/external/client-id'));
const { NotificationCenter, NotificationStore } = require(paths.file('notification-center'));
const { FINISHED_DELAY_MS, ATTENTION_DELAY_MS, WORDS_DELAY_MS } = require(paths.file('session-alerts'));
const { RETRY_AFTER_MS } = require(paths.file('turn-text'));

/** Lets what waits on a promise run; setImmediate is not one of the mocked timers. */
const settle = () => new Promise(resolve => setImmediate(resolve));

const aWindow = () => {
  const sent = [];
  return { sent, destroyed: false, isDestroyed() { return this.destroyed; }, webContents: { send: (...args) => sent.push(args) } };
};

function harness(t, { settings = {}, db } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const state = {
    settings: { desktopNotifications: true, notifyAttention: true, notifyFinished: true, notifyAgents: true, agentTextComputer: true, agentTextPhone: true, notifyQuietMinutes: 30, notificationsArchiveDays: 0, notificationsDeleteDays: 0, warnAgentSetup: !!db, ...settings },
    focused: null, main: aWindow(), own: new Map(), list: undefined, front: null, phone: new Set(),
    live: {}, rows: {}, meta: {}, answers: {},
  };
  const sinks = [];
  const heard = [];
  const did = [];
  const popups = [];
  const listeners = {};
  const handlers = {};
  class Notification {
    static isSupported() { return true; }
    constructor(options) { Object.assign(this, options, { on: (name, fn) => { this[name] = fn; }, show() {}, close: () => { this.closed = true; } }); popups.push(this); }
  }
  const emit = (channel, ...args) => { heard.push([channel, ...args]); for (const sink of sinks) sink(channel, args); };
  const store = new NotificationStore(memoryDatabase());
  const database = memoryDatabase();
  assert.equal(new ActivityStore(database).stamps().size, 0);
  const centre = createAlertCentre({
    app: { on: (name, fn) => { listeners[name] = fn; }, focus: () => did.push('focus the app') },
    Notification, powerMonitor: { getSystemIdleState: () => 'active' }, emit, addSink: sink => sinks.push(sink), log: { warn() {} }, createCenter: deps => new NotificationCenter({ ...deps, store }),
    getHarness: () => ({ id: 'codex', transcriptPath: () => null }),
    ipcMain: { handle: (channel, fn) => { handlers[channel] = fn; }, on() {} },
    store: { database, DATA_DIR: os.tmpdir(), listProjectFolders: () => [], getSetting: () => null, setSetting() {}, ...db },
    settings: () => state.settings,
    // A transcript with the answer of a session, written when the test sets it.
    transcripts: {
      openQuestion: async () => ({ stamp: '1', question: { callId: 'q1', text: 'Which one?', more: 0, at: 0 } }),
      recent: async (row) => {
        const text = state.answers[row.summary];
        const message = { role: 'assistant', content: [{ type: 'text', text }] };
        return { entries: text ? [{ type: 'assistant', timestamp: new Date().toISOString(), message }] : [], complete: true };
      },
    },
    windows: {
      focused: () => state.focused, main: () => state.main, ofSession: id => state.own.get(id), ofNotifications: () => state.list, openNotifications: () => did.push('open the list'),
      bringForward: () => did.push('bring its window'), showMain: () => did.push('show the main window'), createMain: () => did.push('make the main window'),
    },
    sessions: {
      front: () => state.front, onPhone: id => state.phone.has(id),
      all: () => Object.entries(state.live), live: id => state.live[id], row: id => (id in state.rows ? state.rows[id] : { summary: `Session ${id}`, projectPath: '/shop' }), meta: id => state.meta[id],
    },
    projects: {
      byId: id => (id === 'p1' ? { id: 'p1', name: 'Filed', root: db?.root } : null),
      ofFolder: folder => (folder === '/shop' ? { id: 'p2', name: 'Shop', root: db?.root } : null),
    },
  });
  // A turn that ends, with every look at its transcript.
  const finish = async (id) => {
    emit('cli-busy-state', id, true);
    emit('cli-busy-state', id, false);
    t.mock.timers.tick(FINISHED_DELAY_MS);
    await settle();
    for (const wait of RETRY_AFTER_MS) { t.mock.timers.tick(wait); await settle(); }
  };
  const unread = () => centre.notifications.page('unread').items;
  const ask = (channel, ...args) => handlers[channel]({}, ...args);
  return { ...centre, centre: centre.notifications, state, store, heard, did, popups, listeners, ask, emit, finish, unread, tick: ms => t.mock.timers.tick(ms) };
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

test('a session that finishes while nobody looks is shown, sent and kept', async (t) => {
  const h = harness(t);
  await h.finish('a');
  assert.deepEqual([h.popups[0].title, h.popups[0].body], ['Session a', 'Finished and is waiting for you']);
  assert.deepEqual(h.unread().map(i => [i.sessionId, i.title, i.project, i.kind]), [['a', 'Session a', 'Shop', 'finished']]);
  assert.ok(h.heard.some(([channel]) => channel === 'session-alert'));
  assert.ok(h.heard.some(([channel]) => channel === 'notifications-changed'));
});

test('a session set aside until later is told of at its date, with its name and project', (t) => {
  const h = harness(t);
  assert.deepEqual(h.ask('set-session-later', 'a', { until: new Date(60_000).toISOString(), note: 'after the release' }), { ok: true });
  h.tick(60_000);
  assert.deepEqual(h.unread().map(item => [item.title, item.project, item.kind, item.body]), [['Session a', 'Shop', 'attention', 'Back from Later: after the release']]);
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
  assert.deepEqual(h.heard.filter(([channel]) => channel === 'session-quiet').map(([, id, quiet]) => [id, quiet.since]), [['a', 0]]);
  assert.deepEqual(h.unread().map(item => [item.title, item.kind, item.body]), [['Session a', 'attention', 'Working, but quiet for 30m']]);
  h.state.settings = { ...h.state.settings, quietSessions: false };
  h.tick(60_000);
  assert.deepEqual(h.heard.filter(([channel]) => channel === 'session-quiet').at(-1), ['session-quiet', 'a', null]);
  assert.equal(h.popups[0].closed, true);
});

test('what Settings turns off: the computer\'s own, or a kind altogether', async (t) => {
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

test('the list in a window of its own hears the changes', async (t) => {
  const h = harness(t);
  h.state.list = aWindow();
  await h.finish('a');
  assert.deepEqual(h.state.list.sent, [['notifications-changed', { unread: 1, read: 0, archived: 0 }]]);
  h.state.list.destroyed = true;
  await h.finish('b');
  assert.equal(h.state.list.sent.length, 1);
});

test('read in the list, it is taken back from the system and the phones', async (t) => {
  const h = harness(t);
  await h.finish('a');
  h.notifications.move([h.unread()[0].id], 'read');
  assert.equal(h.popups[0].closed, true);
  assert.deepEqual(h.heard.filter(([channel]) => channel === 'session-alert-cleared'), [['session-alert-cleared', 'a']]);
});

test('once a day what is too old goes', async (t) => {
  const h = harness(t, { settings: { notificationsArchiveDays: 1 } });
  await h.finish('a');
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

test('the alert of a turn carries what the agent said, masked, to the computer, the phones and the list', async (t) => {
  const h = harness(t);
  h.state.answers['Session a'] = 'Done.\nThe key is token=hunter2secret now.';
  await h.finish('a');
  const said = 'Done. The key is token=*** now.';
  assert.equal(h.popups[0].body, said);
  assert.equal(h.unread()[0].body, said);
  assert.equal(h.heard.find(([channel]) => channel === 'session-alert')[1].body, said);
});

test('each place says the fixed sentence when the agent\'s words are off there', async (t) => {
  const h = harness(t, { settings: { agentTextComputer: false } });
  h.state.answers['Session a'] = 'All tests pass.';
  await h.finish('a');
  assert.equal(h.popups[0].body, 'Finished and is waiting for you');
  assert.equal(h.unread()[0].body, 'Finished and is waiting for you');
  assert.equal(h.heard.find(([channel]) => channel === 'session-alert')[1].body, 'All tests pass.');

  // The phone keeps the words in its list as in its alerts.
  assert.equal(h.notifications.page('unread', null, 'phone-1').items[0].body, 'All tests pass.');

  h.state.settings = { ...h.state.settings, agentTextComputer: true, agentTextPhone: false };
  h.state.answers['Session b'] = 'All tests pass.';
  await h.finish('b');
  assert.equal(h.popups[1].body, 'All tests pass.');
  assert.equal(h.sessionAlerts.snapshot().find(alert => alert.sessionId === 'b').body, 'Finished and is waiting for you');
  // What a phone lists: the fixed sentence too; the computer's own list has the words.
  assert.deepEqual(h.notifications.page('unread', null, 'phone-1').items.map(item => item.body), Array(2).fill('Finished and is waiting for you'));
  assert.deepEqual(h.unread().map(item => item.body), Array(2).fill('All tests pass.'));
});

test('the words of a question that came late take their place in the list, and nothing is said again', (t) => {
  const h = harness(t);
  h.emit('terminal-notification', 'a', '', 'attention');
  h.tick(WORDS_DELAY_MS);
  h.emit('terminal-notification', 'a', 'Claude Code · Colors: Red or blue?', null);
  assert.deepEqual(h.popups.map(popup => popup.body), ['Needs your input']);
  assert.equal(h.heard.filter(([channel]) => channel === 'session-alert').length, 1);
  assert.deepEqual(h.unread().map(item => [item.body, item.count]), [['Red or blue?', 1]]);
  // Read in the list, it is not raised again by more words.
  h.notifications.move([h.unread()[0].id], 'read');
  h.emit('terminal-notification', 'a', 'Green?', null);
  assert.equal(h.popups.length, 1);
  assert.equal(h.unread().length, 0);
});

test('a notice loses the whole title the CLI gave its session, also one with a colon', (t) => {
  const h = harness(t);
  h.state.live.a = { _cliTitle: 'Fix: login page' };
  h.emit('terminal-notification', 'a', 'Claude Code · Fix: login page: Which size?', 'attention');
  h.tick(ATTENTION_DELAY_MS);
  assert.equal(h.popups[0].body, 'Which size?');
});

test('a change of a project\'s agent setup is warned of, and a click on the warning asks for the differences', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-setup-wiring-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const h = harness(t, { db: { root, database: memoryDatabase(), DATA_DIR: root, listProjectFolders: () => [] } });
  // The session is in front: the warning pops up all the same.
  h.state.meta.a = { projectId: 'p1' };
  h.state.focused = h.state.main;
  h.state.front = 'a';
  h.emit('terminal-data', 'a', 'x');
  for (const name of ['local.sh', '.mcp.json', '.codex/hooks.json', '.claude/hooks/a.sh', '.claude/hooks/b.sh']) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), '{"a":1}\n');
  }
  h.tick(GAP_MS);
  h.emit('cli-busy-state', 'a', false);
  const [item] = h.unread();
  assert.deepEqual([item.kind, item.title, item.setup, item.sessionId], ['agent', 'Agent setup changed: Filed', 'p1', 'a']);
  assert.equal(item.body, 'Changed: local.sh, .mcp.json, .codex/hooks.json, .claude/hooks/a.sh and 1 more. Review the differences.');
  h.popups.at(-1).click();
  assert.deepEqual(h.state.main.sent, [['open-agent-setup', 'p1']]);
  // A session of no project has no setup; a few files are all named.
  h.state.rows.stranger = null;
  h.emit('terminal-data', 'stranger', 'x');
  fs.writeFileSync(path.join(root, 'local.sh'), 'ls\n');
  h.tick(GAP_MS);
  h.emit('cli-busy-state', 'a', false);
  assert.equal(h.unread()[0].body, 'Changed: local.sh. Review the differences.');
  // The dialog asks what differs, and reviews it.
  const changes = h.ask('get-agent-setup-changes', 'p1');
  assert.equal(changes.files.length, 5);
  // A paired device gets the same, without where a file is here and without what local.sh says.
  const forDevice = h.ask('get-agent-setup-changes-device', 'p1').files;
  assert.deepEqual(forDevice.map(file => file.path), changes.files.map(file => file.path));
  const secret = forDevice.find(file => file.path === 'local.sh');
  assert.deepEqual([secret.lines, secret.readOnComputer], [[], true]);
  assert.ok(forDevice.find(file => file.path === '.mcp.json').lines.length > 0);
  assert.deepEqual(h.ask('accept-agent-setup', 'p1', 'stale'), { ok: false, error: 'CHANGED' });
  assert.deepEqual(h.ask('accept-agent-setup', 'p1', changes.hash), { ok: true });
  assert.deepEqual(h.ask('get-agent-setup-changes', 'p1').files, []);
  const main = h.state.main;
  h.state.main = null;
  h.centre.open(item.id);
  assert.deepEqual([h.did.at(-1), main.sent.length], ['make the main window', 1]);
});

test('switched off in Settings, no setup is read', (t) => {
  const database = memoryDatabase();
  const h = harness(t, { settings: { warnAgentSetup: false }, db: { root: os.tmpdir(), database, DATA_DIR: os.tmpdir(), listProjectFolders: () => [] } });
  h.state.meta.a = { projectId: 'p1' };
  h.emit('terminal-data', 'a', 'x');
  assert.deepEqual(database.prepare('SELECT * FROM agent_setup').all(), []);
});

test('the open questions are listed with their session and project, and Answer opens only one that runs', async (t) => {
  const h = harness(t, { settings: { showOpenQuestions: true } });
  h.state.live.a = { projectPath: '/shop' };
  const [one] = await h.ask('get-open-questions');
  assert.deepEqual([one.session, one.project, one.text], ['Session a', 'Shop', 'Which one?']);
  assert.deepEqual(h.ask('open-question-session', 'a'), { opened: true });
  assert.deepEqual(h.state.main.sent, [['open-session-alert', 'a']]);
  assert.deepEqual(h.ask('open-question-session', 'gone'), { opened: false });
  assert.equal(h.state.main.sent.length, 1);
});

test('a question that is dismissed goes from the list, and everybody hears that the list changed', async (t) => {
  const kept = new Map();
  const db = { getSetting: name => kept.get(name) ?? null, setSetting: (name, value) => { kept.set(name, value); } };
  const h = harness(t, { settings: { showOpenQuestions: true, warnAgentSetup: false }, db });
  h.state.live.a = { projectPath: '/shop' };
  const [{ callId }] = await h.ask('get-open-questions');
  const count = () => h.heard.filter(([channel]) => channel === 'open-questions-changed').length;
  const before = count();
  h.ask('dismiss-open-question', callId);
  assert.deepEqual([count() - before, await h.ask('get-open-questions')], [1, []]);
});
