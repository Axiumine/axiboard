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
const { createToolsApp, worldOnDisk } = require('../testing/voice-tools');

const { ChangeLog } = require(srcPaths.file('src/main/manage/change-log'));
const { createChangeView } = require(srcPaths.file('src/main/manage/change-view'));
const { recorder } = require(srcPaths.file('src/main/voice/tools/record'));
const { VoiceChanges } = require(srcPaths.file('src/main/voice/voice-changes'));

const PLAN = {
  goal: 'A drawing',
  steps: [
    { text: 'Look', does: ['adds'] },
    { text: 'Draw', does: ['adds'], apps: ['Figma'] },
  ],
};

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
const undoLast = async (app) => read(await app.voice.spoken.hear("annulla l'ultima cosa", Date.now(), 'hand'));
const renamed = (app, sessionId, after) =>
  app.changes.record({
    sessionId,
    projectId: null,
    tool: 'update_sessions',
    op: 'rename',
    targetType: 'session',
    targetId: 'child',
    targetProjectId: 'app',
    before: { name: null },
    after: { name: after },
  });

test('what the voice does on the screen: the kind of thing, the app, the step, how it ended, and when', () => {
  const app = drawing();
  app.voice.changes.onScreen(app.step, { action: 'click', app: 'Figma', outcome: 'done' });
  app.voice.changes.onScreen(app.step, { action: 'type', app: 'Figma', outcome: 'failed', text: 'a secret' });
  const [typed, clicked] = app.changes.of('user:voice');
  assert.deepEqual([clicked.op, clicked.targetType, clicked.targetId, clicked.after, clicked.confirmed], ['click', 'screen', 'Figma', { step: 2, outcome: 'done' }, true]);
  assert.ok(clicked.at > 0);
  assert.doesNotMatch(JSON.stringify(typed), /secret/);
  assert.deepEqual(
    app.voice.changes.list().map(({ what, before, after, canUndo }) => [what, before, after, canUndo]),
    [
      ['Typed in Figma', [], ['Step of the plan: 2', 'How it ended: failed'], false],
      ['Clicked in Figma', [], ['Step of the plan: 2', 'How it ended: done'], false],
    ],
  );
  assert.throws(() => app.voice.changes.onScreen(app.step, { action: 'click', app: 'Mail', outcome: 'done' }), /does not name this app/);
});

test('a thing on the screen that a newer version did is still told', () => {
  const app = createVoiceApp();
  app.changes.record({ sessionId: 'user:voice', projectId: null, tool: 'screen', op: 'pinch', targetType: 'screen', targetId: 'Figma', targetProjectId: null, before: {}, after: {}, confirmed: true });
  assert.equal(app.voice.changes.list()[0].what, 'Did something in Figma');
});

test("a session started by voice is there without its prompt, and stays the user's", async () => {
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
  assert.equal(app.changes.of('lead')[0].undoneAt, null, "the change of a session is not the voice's");
});

test('what the user had said yes to is undone too, where there is a way back; where there is none, the one before it is left alone', async () => {
  const app = createVoiceApp();
  withChannels(app.world);
  app.world.rows.get('child').name = 'Second';
  const change = { sessionId: 'user:voice', projectId: null, tool: 'update_sessions', op: 'rename', targetType: 'session', targetId: 'child', targetProjectId: 'app', before: { name: null }, after: { name: 'Second' }, confirmed: true };
  app.changes.record(change);
  app.changes.record({ ...change, sessionId: 'lead' });
  assert.deepEqual([app.voice.changes.list()[0].canUndo, app.host.app.changes().of('lead')[0].confirmed], [true, true]);
  assert.match((await app.world.userUndo('lead', app.changes.of('lead')[0].id)).error, /confirmed by the user/, "a session's stays");
  const conversation = app.voice.control.startConversation();
  conversation.hears('open a session in app', 'hand');
  await app.voice.control.call('start_session', { project: 'App' }, conversation);
  for (let time = 0; time < 2; time++) assert.equal((await undoLast(app)).did, 'cannot-undo');
  assert.equal(app.world.rows.get('child').name, 'Second');
  app.changes.record(change);
  const both = await Promise.all([undoLast(app), undoLast(app)]);
  assert.deepEqual(
    both.map(({ did }) => did),
    ['undone', 'cannot-undo'],
    'said twice, never the same one twice',
  );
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
  database
    .prepare(
      `INSERT INTO session_changes (at, sessionId, projectId, tool, op, targetType, targetId, targetProjectId, before, after)
    VALUES (?, 'lead', 'app', 'update_sessions', 'rename', 'session', 'child', 'app', '{"name":null}', '{"name":"New"}')`,
    )
    .run(Date.now());
  const log = new ChangeLog(database);
  assert.deepEqual([log.last('lead').op, log.last('lead').after], ['rename', { name: 'New' }]);
  log.record({ sessionId: 'user:voice', projectId: null, tool: 'screen', op: 'click', targetType: 'screen', targetId: 'Figma', targetProjectId: null, before: {}, after: { step: 1, outcome: 'done' }, confirmed: true });
  assert.deepEqual([new ChangeLog(database).of('user:voice').length, log.of('lead').length, log.last('user:voice')], [1, 1, null]);
  assert.deepEqual(log.sessions().sort(), ['lead', 'user:voice']);
});

/** The plan of App with a phase the voice put in it, and a way to say things to the voice. */
function noting(t) {
  const { world, top } = worldOnDisk(t);
  const app = createToolsApp({ world });
  t.after(() => {
    app.host.app.confirmations().closeAll();
  });
  const log = app.changes;
  const names = { session: (id) => world.cached.get(id)?.aiTitle ?? id, project: (id) => world.projects.find((project) => project.id === id)?.name, track: () => null };
  const undone = [];
  const view = createChangeView({
    log: () => log,
    names,
    undo: async (_id, change) => {
      undone.push(change);
      log.markUndone(change);
      return { ok: true };
    },
  });
  const changes = new VoiceChanges({ log: () => log, confirmations: () => app.host.app.confirmations(), mayUndo: () => app.allowed.voiceMayWrite === true, view });
  return { ...app, top, log, undone, undo: async () => read(await changes.undoLast()) };
}

test('all that the voice does is in the log, without a word of it, and none of it is passed over by "undo the last thing"', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = noting(t);
  const wanted = [
    ['add_note', { project: 'Bosco', text: 'a secret' }, 'note in bosco: a secret', 'Added a note to Bosco'],
    ['put_draft', { session: 'Trees', text: 'a secret' }, 'write a draft for trees: a secret', 'Wrote a draft in the session “Trees”'],
    ['watch', { session: 'Menu' }, 'tell me when menu is done', 'Watched the session “Menu”'],
    ['send_to_session', { session: 'Trees', text: 'a secret' }, 'tell trees a secret', 'Sent a message to the session “Trees”'],
    ['stop_session', { session: 'Trees' }, 'stop trees', 'Stopped the session “Trees”'],
  ];
  for (const [name, args, said, what] of wanted) {
    app.conversation.hears(said, 'hand');
    const { value, error } = await app.call(name, args);
    assert.equal(error, undefined, name);
    if (value.status === 'waiting') await app.yes(value.requestId);
    assert.deepEqual(await app.undo(), { did: 'cannot-undo', what }, name);
  }
  // Asked again while it is watched, or refused, it is not one more.
  app.conversation.hears('tell me when menu is done', 'hand');
  await app.call('watch', { session: 'Menu' });
  app.answers.put = { ok: false, error: 'It is not open.' };
  app.conversation.hears('write a draft for trees: hello', 'hand');
  await app.call('put_draft', { session: 'Trees', text: 'hello' });
  const rows = app.log.of('user:voice');
  assert.deepEqual(
    rows.map(({ op, targetProjectId }) => [op, targetProjectId]),
    [
      ['stop_session', 'bosco'],
      ['send_to_session', 'bosco'],
      ['watch', 'vela'],
      ['put_draft', 'bosco'],
      ['add_note', 'bosco'],
    ],
  );
  assert.doesNotMatch(JSON.stringify(rows), /secret/);
  // One that is in no project is still in the log.
  const alone = [];
  recorder(
    () => ({
      record: (change) => {
        alone.push([change.targetId, change.targetProjectId]);
      },
    }),
    () => null,
  )({ op: 'watch', session: 'login' });
  assert.deepEqual(alone, [['login', null]]);
  assert.deepEqual(app.undone, []);
});

test('what was done a while ago is undone only after a yes, which says what it is and when it was', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 2) });
  const app = noting(t);
  const change = () => app.log.record({ sessionId: 'user:voice', projectId: null, tool: 'update_plan', op: 'change_plan', targetType: 'project', targetId: 'vela', targetProjectId: 'vela', before: {}, after: {}, confirmed: true });
  const minute = 60_000;
  const what = 'Changed the plan of Vela';
  change();
  t.mock.timers.tick(10 * minute);
  assert.deepEqual(await app.undo(), { did: 'undone', what }, 'just now');
  for (const [after, when] of [
    [11 * minute, '11 minutes ago'],
    [3 * 60 * minute, '3 hours ago'],
    [72 * 60 * minute, '3 days ago'],
  ]) {
    change();
    t.mock.timers.tick(after);
    const undoing = app.undo();
    await new Promise(setImmediate);
    const { id, title, details, answers, where, tool } = app.question();
    assert.deepEqual(
      [tool, title, answers, where, details],
      [
        'undo_change',
        'Undo something of a while ago',
        'voice-or-click',
        'computer',
        [
          { label: 'What', value: what },
          { label: 'When', value: when },
        ],
      ],
    );
    app.host.app.confirmations().answer(id, true);
    assert.deepEqual(await undoing, { did: 'undone', what });
  }
  assert.equal(app.undone.length, 4);
});

test('what was done a while ago is undone at once when the user lets the voice write without asking', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 2) });
  const app = noting(t);
  app.allowed.voiceMayWrite = true;
  app.log.record({ sessionId: 'user:voice', projectId: null, tool: 'update_plan', op: 'change_plan', targetType: 'project', targetId: 'vela', targetProjectId: 'vela', before: {}, after: {}, confirmed: true });
  t.mock.timers.tick(3 * 60 * 60_000);
  assert.deepEqual([await app.undo(), app.question(), app.undone.length], [{ did: 'undone', what: 'Changed the plan of Vela' }, undefined, 1]);
});

test('with a no, no answer or another question open, what was done a while ago stays', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 0, 2) });
  const app = noting(t);
  app.log.record({ sessionId: 'user:voice', projectId: null, tool: 'update_plan', op: 'change_plan', targetType: 'project', targetId: 'vela', targetProjectId: 'vela', before: {}, after: {}, confirmed: true });
  t.mock.timers.tick(60 * 60_000);
  const confirmations = app.host.app.confirmations();
  const ends = [
    [
      'You said no.',
      () => {
        confirmations.answer(app.question().id, false);
      },
    ],
    [
      'There was no answer in time.',
      () => {
        t.mock.timers.tick(60_000);
      },
    ],
    [
      'The question was taken away.',
      () => {
        confirmations.closeAll();
      },
    ],
  ];
  for (const [why, end] of ends) {
    const undoing = app.undo();
    await new Promise(setImmediate);
    end();
    assert.deepEqual(await undoing, { did: 'not-undone', what: 'Changed the plan of Vela', why });
  }
  await app.call('stop_session', { session: 'Menu' });
  assert.match((await app.undo()).why, /^Another question of the voice waits/);
  assert.deepEqual(app.undone, []);
});
