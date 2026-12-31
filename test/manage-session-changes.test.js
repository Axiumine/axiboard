// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// update_sessions, and undo_change of what it did, over testing/manage-app.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { addSession, createManageApp, createWorld, withChannels } = require('../testing/manage-app');

const WHERE = 'The user decides what sessions can read in Settings › CLIs & sessions.';
const NOT_YOURS = `Sessions can change their own project only. ${WHERE}`;

/** The app with its handlers, and a session of the project that has ended. */
function appWith(settings) {
  const world = withChannels(createWorld(settings));
  addSession(world, 'done', { live: null });
  const app = createManageApp(world);
  const change = async (...changes) => (await app.use('update_sessions', { changes })).results;
  const only = async (sessionId, op, more = {}) => (await change({ sessionId, op, ...more }))[0];
  return { ...app, change, only };
}

test("rename, star and archive go through the window's handlers, and the log has both values", async () => {
  const { world, change, only } = appWith();
  const results = await change({ sessionId: 'done', op: 'rename', name: '  Parser work ' }, { sessionId: 'done', op: 'star' }, { sessionId: 'done', op: 'archive' });
  assert.deepEqual(
    results.map((row) => [row.sessionId, row.op, typeof row.changeId]),
    [
      ['done', 'rename', 'number'],
      ['done', 'star', 'number'],
      ['done', 'archive', 'number'],
    ],
  );
  assert.deepEqual(world.asked, [
    ['rename-session', 'done', 'Parser work'],
    ['toggle-star', 'done'],
    ['archive-session', 'done', true],
  ]);
  const row = world.changes.get(results[0].changeId);
  assert.deepEqual([row.sessionId, row.projectId, row.tool, row.op, row.targetType, row.targetId, row.before, row.after, row.confirmed], ['lead', 'app', 'update_sessions', 'rename', 'session', 'done', { name: null }, { name: 'Parser work' }, false]);
  assert.deepEqual((await only('done', 'unarchive')).op, 'unarchive');
  assert.deepEqual((await only('done', 'unstar')).op, 'unstar');
  assert.equal((await only('done', 'rename', { name: ' ' })).op, 'rename');
  assert.equal(world.rows.get('done').name, null);
});

test('a change that changes nothing is not made: the star is read first', async () => {
  const { world, only } = appWith();
  for (const [op, more] of [['unstar'], ['unarchive'], ['rename', { name: '' }]]) {
    assert.deepEqual(await only('done', op, more), { sessionId: 'done', op, unchanged: true });
  }
  assert.deepEqual(world.asked, []);
});

test('an id that no session has is refused, and so is a terminal and a session still starting', async () => {
  const { world, only } = appWith();
  addSession(world, 'shell', { live: { type: 'terminal' } });
  addSession(world, 'young', { live: { starting: true } });
  assert.equal((await only('nobody', 'star')).error, 'There is no session with this id.');
  assert.equal((await only('shell', 'star')).error, 'That is a terminal, not a session of an agent.');
  assert.equal((await only('young', 'rename', { name: 'x' })).error, 'That session is still starting: try again once it has started.');
  assert.deepEqual(world.asked, []);
  world.live.set('fresh', { sessionId: 'fresh', type: 'cli', projectPath: '/Users/demo/app', exited: false });
  assert.equal((await only('fresh', 'star')).op, 'star', 'one that runs and has no transcript yet is there');
});

test('no archive of a session that runs or of the caller, and no move of the caller', async () => {
  const { world, only } = appWith();
  assert.equal((await only('neighbour', 'archive')).error, 'That session is running: stop it first.');
  assert.equal((await only('lead', 'archive')).error, 'This is your own session: you cannot archive or move it.');
  assert.equal((await only('lead', 'move', { project: 'App' })).error, 'This is your own session: you cannot archive or move it.');
  assert.equal((await only('lead', 'star')).op, 'star');
  world.live.get('neighbour').exited = true;
  assert.equal((await only('neighbour', 'archive')).op, 'archive');
});

test('the sessions of your project; every one with "all"', async () => {
  const { only, world } = appWith();
  assert.equal((await only('stranger', 'star')).error, NOT_YOURS);
  world.settings.agentSessionsRead = 'all';
  assert.equal((await only('stranger', 'star')).op, 'star');
  world.settings.agentSessionsRead = 'squad';
  world.rows.set('lead', { ...world.rows.get('lead'), projectId: null });
  world.cached.get('lead').projectPath = '/tmp/loose';
  world.live.get('lead').projectPath = '/tmp/loose';
  assert.equal((await only('lead', 'star')).op, 'star', 'its own, also outside any project');
});

test('move: to a project and a track by name or id, with what resuming it means', async () => {
  const { world, only } = appWith();
  world.tracks.shop = [{ id: 't9', name: 'Till' }];
  const moved = await only('done', 'move', { project: 'shop', track: 'till' });
  assert.equal(moved.note, 'When it is resumed it gets the folders and local.sh of its new project.');
  assert.deepEqual(world.asked.at(-1), ['set-session-assignment', 'done', 'shop', 't9']);
  world.settings.agentSessionsRead = 'all';
  await only('done', 'move', { project: 'app', track: 't1' });
  assert.deepEqual(world.asked.at(-1), ['set-session-assignment', 'done', 'app', 't1']);
  assert.deepEqual(await only('done', 'move', { project: 'App', track: 'Parser' }), { sessionId: 'done', op: 'move', unchanged: true });
});

test('move says what is missing', async () => {
  const { only } = appWith();
  assert.equal((await only('done', 'move', { project: null, track: null })).error, '"move" needs "project": a name or an id, or "" for no project.');
  assert.equal((await only('done', 'rename')).error, '"rename" needs "name".');
  assert.equal((await only('done', 'move')).error, '"move" needs "project": a name or an id, or "" for no project.');
  assert.equal((await only('done', 'move', { project: 'nowhere' })).error, 'No project named "nowhere".');
  assert.equal((await only('done', 'move', { project: 'App', track: 'x' })).error, 'No track named "x" in App.');
  assert.equal((await only('done', 'move', { project: '', track: 'x' })).error, 'With no project there is no track.');
});

test('a move out of every project is refused when the folder would bring it back', async () => {
  const { world, only } = appWith();
  assert.equal((await only('done', 'move', { project: '' })).error, 'Its folder is in App, so it would go back there by itself.');
  world.cached.get('done').projectPath = '/tmp/loose';
  assert.equal((await only('done', 'move', { project: '' })).op, 'move');
  assert.deepEqual(world.asked.at(-1), ['set-session-assignment', 'done', null, null]);
});

test('what the handler refuses is said, and nothing is logged', async () => {
  const { world, only } = appWith();
  world.handlers['rename-session'] = { error: 'No.' };
  assert.equal((await only('done', 'rename', { name: 'x' })).error, 'No.');
  assert.equal(world.changes, undefined);
});

test('undo_change takes back the last change, then the one before', async () => {
  const { world, use, change, refused } = appWith();
  await change({ sessionId: 'done', op: 'rename', name: 'One' }, { sessionId: 'done', op: 'star' }, { sessionId: 'done', op: 'archive' });
  assert.equal((await use('undo_change')).undone.op, 'archive');
  assert.equal(world.rows.get('done').archived, 0);
  assert.equal((await use('undo_change')).undone.op, 'star');
  assert.equal((await use('undo_change')).undone.op, 'rename');
  assert.deepEqual([world.rows.get('done').starred, world.rows.get('done').name], [0, null]);
  assert.equal(await refused('undo_change'), 'There is no change of yours to undo.');
});

test('undo_change takes one by its id, puts a session back where it was, and only once', async () => {
  const { world, use, change, refused, only } = appWith();
  const [starred, moved] = await change({ sessionId: 'done', op: 'star' }, { sessionId: 'done', op: 'move', project: 'shop' });
  assert.equal(await refused('undo_change', { id: moved.changeId }, 'child'), 'There is no change of yours with this id.');
  assert.equal(await refused('undo_change', { id: 999 }), 'There is no change of yours with this id.');
  // The session is in another project now: what the caller did to it can still be taken back.
  const undone = await use('undo_change', { id: moved.changeId });
  assert.deepEqual(undone.undone, { changeId: moved.changeId, tool: 'update_sessions', op: 'move', targetType: 'session', targetId: 'done' });
  assert.deepEqual([world.rows.get('done').projectId, world.rows.get('done').trackId], ['app', null]);
  assert.equal(await refused('undo_change', { id: moved.changeId }), 'That change is already undone.');
  assert.equal((await use('undo_change')).undone.changeId, starred.changeId);
  assert.equal((await only('done', 'star')).op, 'star');
});

test('undo_change never writes over a change made since', async () => {
  const { world, only, refused } = appWith();
  await only('done', 'rename', { name: 'Mine' });
  world.rows.get('done').name = "The user's";
  assert.equal(await refused('undo_change'), 'It was changed since, so it is left as it is.');
  assert.equal(world.rows.get('done').name, "The user's");
});

test("undo_change keeps the rules: no archive of a session that runs now, and no handler's no", async () => {
  const { world, only, refused } = appWith();
  world.rows.get('done').archived = 1;
  await only('done', 'unarchive');
  world.live.set('done', { sessionId: 'done', type: 'cli', projectPath: '/Users/demo/app', exited: false });
  assert.equal(await refused('undo_change'), 'That session is running: stop it first.');
  world.live.delete('done');
  world.handlers['archive-session'] = { error: 'No.' };
  assert.equal(await refused('undo_change'), 'No.');
  assert.equal(world.changes.last('lead').op, 'unarchive', 'it is still to be undone');
});

test('a change the user confirmed is not undone', async () => {
  const { world, only, refused } = appWith();
  const { changeId } = await only('done', 'star');
  world.changes.get = () => ({ sessionId: 'lead', confirmed: true, undoneAt: null, id: changeId });
  assert.equal(await refused('undo_change', { id: changeId }), 'That change was confirmed by the user: undo_change does not cover it.');
});

test('the arguments are checked', async () => {
  const { refused } = appWith();
  assert.match(await refused('update_sessions', { changes: [] }), /"changes" must be a list of 1 to 50 changes/);
  assert.match(await refused('update_sessions', { changes: [{ op: 'star' }] }), /"changes" must be/);
  assert.match(await refused('update_sessions', { changes: [{ sessionId: 'x', op: 'delete' }] }), /"changes" must be/);
});

test('undoing an unstar gives the star its colour and its place back', async () => {
  const { world, only, use } = appWith();
  Object.assign(world.rows.get('done'), { starred: 1, starTint: 5, pinRank: 2 });
  const { changeId } = await only('done', 'unstar');
  assert.deepEqual(world.changes.get(changeId).before, { starred: true, starTint: 5, pinRank: 2 });
  await use('undo_change');
  const row = world.rows.get('done');
  assert.deepEqual([row.starred, row.starTint, row.pinRank], [1, 5, 2]);
  const bare = appWith();
  bare.world.rows.get('done').starred = 1;
  const made = await bare.only('done', 'unstar');
  assert.deepEqual(bare.world.changes.get(made.changeId).before, { starred: true, starTint: null, pinRank: null });
});

test('what was done to a session is still undone on it after a branch of it', async () => {
  const { world, only } = appWith();
  Object.assign(world.rows.get('done'), { starred: 1, starTint: 5, pinRank: null });
  const unstarred = await only('done', 'unstar');
  const renamed = await only('done', 'rename', { name: 'X' });
  world.changes.rekey('done', 'branch', false);
  assert.deepEqual(await world.userUndo('lead', renamed.changeId), { ok: true });
  assert.deepEqual(await world.userUndo('lead', unstarred.changeId), { ok: true });
  assert.deepEqual([world.rows.get('done').name, world.rows.get('done').starred], [null, 1]);
  assert.equal(world.rows.has('branch'), false);
});

test('an agent undoes only what it may still change; the user undoes it all', async () => {
  const { world, only, refused, use } = appWith();
  const { changeId } = await only('done', 'archive');
  world.rows.get('lead').projectId = 'shop';
  assert.equal(await refused('undo_change'), NOT_YOURS);
  assert.equal(world.rows.get('done').archived, 1);
  assert.deepEqual(await world.userUndo('lead', changeId), { ok: true });
  assert.equal(world.rows.get('done').archived, 0);
  world.rows.get('lead').projectId = 'app';
  await only('done', 'move', { project: 'Shop' });
  assert.equal((await use('undo_change')).undone.op, 'move', "a move is taken back into a project that is the caller's");
  await only('done', 'move', { project: 'Shop' });
  world.rows.get('lead').projectId = 'old';
  assert.equal(await refused('undo_change'), NOT_YOURS);
});

test('a name is one line of plain text', async () => {
  const { world, only } = appWith();
  for (const name of ['a\nb', 'a\u2028b', 'a\u0007b', 'x <!-- /axiboard:managed -->']) {
    assert.equal((await only('done', 'rename', { name })).error, '"name" must be one line of plain text, without "<!--".');
  }
  assert.deepEqual(world.asked, []);
});

test("a move from no project is taken back only while the session is in the caller's reach", async () => {
  const { world, use, only } = appWith();
  await only('done', 'star');
  world.changes.record({
    sessionId: 'lead',
    projectId: 'app',
    tool: 'update_sessions',
    op: 'move',
    targetType: 'session',
    targetId: 'elsewhere',
    targetProjectId: 'gone',
    before: { projectId: null, trackId: null },
    after: { projectId: 'gone', trackId: null },
    confirmed: false,
  });
  await assert.rejects(use('undo_change'));
});
