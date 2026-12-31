// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of session-alert-wiring.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { harness, SWEEP_MS, WORDS_DELAY_MS, ATTENTION_DELAY_MS } = require('./helpers/session-alert-wiring-world');
const { GAP_MS } = require(paths.file('agent-setup/service'));

test('read in the list, it is taken back from the system and the phones', async (t) => {
  const h = harness(t);
  await h.finish('a');
  h.notifications.move([h.unread()[0].id], 'read');
  assert.equal(h.popups[0].closed, true);
  assert.deepEqual(
    h.heard.filter(([channel]) => channel === 'session-alert-cleared'),
    [['session-alert-cleared', 'a']],
  );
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

test("each place says the fixed sentence when the agent's words are off there", async (t) => {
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
  assert.equal(h.sessionAlerts.snapshot().find((alert) => alert.sessionId === 'b').body, 'Finished and is waiting for you');
  // What a phone lists: the fixed sentence too; the computer's own list has the words.
  assert.deepEqual(
    h.notifications.page('unread', null, 'phone-1').items.map((item) => item.body),
    Array(2).fill('Finished and is waiting for you'),
  );
  assert.deepEqual(
    h.unread().map((item) => item.body),
    Array(2).fill('All tests pass.'),
  );
});

test('the words of a question that came late take their place in the list, and nothing is said again', (t) => {
  const h = harness(t);
  h.emit('terminal-notification', 'a', '', 'attention');
  h.tick(WORDS_DELAY_MS);
  h.emit('terminal-notification', 'a', 'Claude Code · Colors: Red or blue?', null);
  assert.deepEqual(
    h.popups.map((popup) => popup.body),
    ['Needs your input'],
  );
  assert.equal(h.heard.filter(([channel]) => channel === 'session-alert').length, 1);
  assert.deepEqual(
    h.unread().map((item) => [item.body, item.count]),
    [['Red or blue?', 1]],
  );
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

test("a change of a project's agent setup is warned of, and a click on the warning asks for the differences", (t) => {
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
  assert.deepEqual(
    forDevice.map((file) => file.path),
    changes.files.map((file) => file.path),
  );
  const secret = forDevice.find((file) => file.path === 'local.sh');
  assert.deepEqual([secret.lines, secret.readOnComputer], [[], true]);
  assert.ok(forDevice.find((file) => file.path === '.mcp.json').lines.length > 0);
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
  const db = {
    getSetting: (name) => kept.get(name) ?? null,
    setSetting: (name, value) => {
      kept.set(name, value);
    },
  };
  const h = harness(t, { settings: { showOpenQuestions: true, warnAgentSetup: false }, db });
  h.state.live.a = { projectPath: '/shop' };
  const [{ callId }] = await h.ask('get-open-questions');
  const count = () => h.heard.filter(([channel]) => channel === 'open-questions-changed').length;
  const before = count();
  h.ask('dismiss-open-question', callId);
  assert.deepEqual([count() - before, await h.ask('get-open-questions')], [1, []]);
});

test('a permission answered outside the terminal types the first choice into the session, and nothing once it has ended', async (t) => {
  const h = harness(t);
  const typed = [];
  h.state.live.a = { projectPath: '/shop', _needsAttention: true, pty: { write: (key) => typed.push(key) } };
  h.state.pending = [{ id: 'c1', name: 'Bash', input: { command: 'npm test' } }];
  h.emit('terminal-notification', 'a', 'Claude needs your permission to use Bash', 'attention');
  assert.equal((await h.ask('get-asked-permission', 'a')).text, 'npm test');
  assert.deepEqual(await h.ask('answer-permission', 'a', 'c1', true), { ok: true });
  assert.deepEqual(typed, ['1']);
  h.state.pending = [{ id: 'c2', name: 'Bash', input: { command: 'ls' } }];
  h.state.live.a.exited = true;
  assert.ok((await h.ask('answer-permission', 'a', 'c2', true)).error);
  assert.equal(typed.length, 1);
});
