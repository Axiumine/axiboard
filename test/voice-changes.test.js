// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the voice did, in the log of changes: what is written of it and what is
// not, and "undo the last thing", which is about the voice's own changes only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { createVoiceApp } = require('../testing/voice-app');
const { withChannels } = require('../testing/manage-app');

const { ChangeLog } = require(srcPaths.file('src/main/manage/change-log'));

const PLAN = { goal: 'A drawing', steps: [{ text: 'Look', does: ['adds'] }, { text: 'Draw', does: ['adds'], apps: ['Figma'] }] };

/** The voice at the second step of an approved plan. */
function drawing() {
  const app = createVoiceApp();
  const { control, plans } = app.voice;
  const plan = control.propose(PLAN, control.startConversation());
  plans.inSight(plan, 1, true);
  plans.approve(plan, 'do-it');
  plans.finish(plans.begin(plan, 'step-1'), 'done');
  const step = plans.begin(plan, 'step-2');
  plans.stop();
  return { ...app, step };
}
/** What an undo says, with its words as the user reads them. */
const read = ({ did, what, why }) => ({ did, ...(what && { what: what.value }), ...(why && { why: why.value }) });
const undoLast = async app => read(await app.voice.spoken.hear('annulla l\'ultima cosa', Date.now()));
const renamed = (app, sessionId, after) => app.changes.record({
  sessionId, projectId: null, tool: 'update_sessions', op: 'rename', targetType: 'session', targetId: 'child', targetProjectId: 'app', before: { name: null }, after: { name: after },
});

test('what the voice does on the screen: the kind of thing, the app, the step, how it ended, and when', () => {
  const app = drawing();
  app.voice.changes.onScreen(app.step, { action: 'click', app: 'Figma', outcome: 'done' });
  app.voice.changes.onScreen(app.step, { action: 'type', app: 'Figma', outcome: 'failed', text: 'a secret' });
  const [typed, clicked] = app.changes.of('user:voice');
  assert.deepEqual([clicked.op, clicked.targetType, clicked.targetId, clicked.after, clicked.confirmed], ['click', 'screen', 'Figma', { step: 2, outcome: 'done' }, true]);
  assert.ok(clicked.at > 0);
  assert.doesNotMatch(JSON.stringify(typed), /secret/);
  assert.deepEqual(app.voice.changes.list().map(({ what, before, after, canUndo }) => [what, before, after, canUndo]), [
    ['Typed in Figma', [], ['Step of the plan: 2', 'How it ended: failed'], false], ['Clicked in Figma', [], ['Step of the plan: 2', 'How it ended: done'], false],
  ]);
  assert.throws(() => app.voice.changes.onScreen(app.step, { action: 'click', app: 'Mail', outcome: 'done' }), /does not name this app/);
});

test('a thing on the screen that a newer version did is still told', () => {
  const app = createVoiceApp();
  app.changes.record({ sessionId: 'user:voice', projectId: null, tool: 'screen', op: 'pinch', targetType: 'screen', targetId: 'Figma', targetProjectId: null, before: {}, after: {}, confirmed: true });
  assert.equal(app.voice.changes.list()[0].what, 'Did something in Figma');
});

test('a session started by voice is there without its prompt, and stays the user\'s', async () => {
  const app = createVoiceApp();
  await app.voice.control.call('start_session', { project: 'App', prompt: 'a secret task' }, app.voice.control.startConversation());
  app.confirmations.answer(app.confirmations.list()[0].id, true);
  while (!app.changes.of('user:voice').length) await new Promise(setImmediate);
  const [change] = app.changes.of('user:voice');
  assert.deepEqual([change.op, change.targetId, change.targetProjectId, change.confirmed], ['start_session', 'new-1', 'app', true]);
  assert.doesNotMatch(JSON.stringify(change), /secret/);
  assert.equal(app.voice.changes.list()[0].what, 'Started the session “Title of new-1”');
  assert.deepEqual(await undoLast(app), { did: 'cannot-undo', what: 'Started the session “Title of new-1”' });
  // Before its first message it has no title, and its id would say nothing.
  app.voice.changes.sessionStarted('never-seen', 'app');
  assert.equal(app.voice.changes.list()[0].what, 'Started a session in App');
});

test('"undo the last thing" is the voice\'s last one alone, and one after the other', async () => {
  const app = createVoiceApp();
  withChannels(app.world);
  assert.deepEqual(await app.voice.changes.undoLast(), { did: 'nothing-to-undo' });
  app.world.rows.get('child').name = 'Second';
  app.changes.record({ sessionId: 'user:voice', projectId: null, tool: 'update_sessions', op: 'star', targetType: 'session', targetId: 'neighbour', targetProjectId: 'app', before: { starred: false }, after: { starred: true } });
  renamed(app, 'user:voice', 'Second');
  renamed(app, 'lead', 'Second');
  assert.deepEqual(await undoLast(app), { did: 'undone', what: 'Renamed the session “Second”' });
  assert.equal(app.world.rows.get('child').name, null);
  const star = await undoLast(app);
  assert.deepEqual([star.did, star.what], ['not-undone', 'Pinned the session “Title of neighbour”']);
  assert.match(star.why, /changed since/);
  assert.equal(app.changes.of('lead')[0].undoneAt, null, 'the change of a session is not the voice\'s');
});

test('what the user had said yes to is undone too, where there is a way back; where there is none, the one before it is left alone', async () => {
  const app = createVoiceApp();
  withChannels(app.world);
  app.world.rows.get('child').name = 'Second';
  const change = { sessionId: 'user:voice', projectId: null, tool: 'update_sessions', op: 'rename', targetType: 'session', targetId: 'child', targetProjectId: 'app', before: { name: null }, after: { name: 'Second' }, confirmed: true };
  app.changes.record(change);
  app.changes.record({ ...change, sessionId: 'lead' });
  assert.deepEqual([app.voice.changes.list()[0].canUndo, app.host.app.changes().of('lead')[0].confirmed], [true, true]);
  assert.match((await app.world.userUndo('lead', app.changes.of('lead')[0].id)).error, /confirmed by the user/, 'a session\'s stays');
  const conversation = app.voice.control.startConversation();
  conversation.hears('open a session in app');
  await app.voice.control.call('start_session', { project: 'App' }, conversation);
  for (let time = 0; time < 2; time++) assert.equal((await undoLast(app)).did, 'cannot-undo');
  assert.equal(app.world.rows.get('child').name, 'Second');
  app.changes.record(change);
  const both = await Promise.all([undoLast(app), undoLast(app)]);
  assert.deepEqual(both.map(({ did }) => did), ['undone', 'cannot-undo'], 'said twice, never the same one twice');
  assert.equal(app.world.rows.get('child').name, null);
});

test('the undo tool of a session reaches no change of the voice', async () => {
  const app = createVoiceApp();
  withChannels(app.world);
  const id = renamed(app, 'user:voice', 'Second');
  assert.match(await app.refused('undo_change', { id }), /no change of yours with this id/);
});

test('a database of an earlier version is read as it is, and takes what the voice does', () => {
  const database = memoryDatabase();
  database.exec(`CREATE TABLE session_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, sessionId TEXT NOT NULL, projectId TEXT, tool TEXT NOT NULL, op TEXT NOT NULL, targetType TEXT NOT NULL, targetId TEXT NOT NULL,
    targetProjectId TEXT, before TEXT NOT NULL, after TEXT NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0, undoneAt INTEGER)`);
  database.prepare(`INSERT INTO session_changes (at, sessionId, projectId, tool, op, targetType, targetId, targetProjectId, before, after)
    VALUES (?, 'lead', 'app', 'update_sessions', 'rename', 'session', 'child', 'app', '{"name":null}', '{"name":"New"}')`).run(Date.now());
  const log = new ChangeLog(database);
  assert.deepEqual([log.last('lead').op, log.last('lead').after], ['rename', { name: 'New' }]);
  log.record({ sessionId: 'user:voice', projectId: null, tool: 'screen', op: 'click', targetType: 'screen', targetId: 'Figma', targetProjectId: null, before: {}, after: { step: 1, outcome: 'done' }, confirmed: true });
  assert.deepEqual([new ChangeLog(database).of('user:voice').length, log.of('lead').length, log.last('user:voice')], [1, 1, null]);
  assert.deepEqual(log.sessions().sort(), ['lead', 'user:voice']);
});
