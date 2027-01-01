// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the window shows of a session's changes (manage/change-view.ts), its
// channels (ipc/session-changes.ts), and the user's own undo of one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { addSession, createManageApp, createWorld, lazyChanges, withChannels } = require('../testing/manage-app');

const { createChangeView } = require(srcPaths.file('src/main/manage/change-view'));
const { registerSessionChanges } = require(srcPaths.file('src/main/ipc/session-changes'));

const CHANGED = 'It was changed since, so it is left as it is.';

function setup() {
  const world = withChannels(createWorld({ agentSessionsRead: 'all' }));
  world.live.delete('stranger');
  world.tracks.shop = [{ id: 'till', name: 'Till', status: 'active' }];
  world.changes = lazyChanges()();
  const app = createManageApp(world);
  const view = createChangeView({
    log: () => world.changes,
    names: {
      session: (id) => world.rows.get(id)?.name ?? world.cached.get(id)?.aiTitle ?? id,
      project: (id) => world.projects.find((row) => row.id === id)?.name,
      track: (projectId, id) => world.tracks[projectId]?.find((row) => row.id === id)?.name,
    },
    undo: (sessionId, id) => world.userUndo(sessionId, id),
  });
  const change = async (op, more = {}, sessionId = 'neighbour') => (await app.use('update_sessions', { changes: [{ sessionId, op, ...more }] })).results[0];
  const project = (op, more = {}) => app.use('update_project', { op, project: 'Shop', ...more });
  return { ...app, view, change, project };
}

const said = (rows) => rows.map(({ what, before, after }) => [what, before, after]);

test('each change says what it was, newest first, with the values before and after', async () => {
  const { world, view, change, project } = setup();
  addSession(world, 'ended', { live: null, title: 'Old work' });
  await change('rename', { name: 'Tidy up' });
  await change('star');
  await change('archive', {}, 'ended');
  await change('move', { project: 'shop', track: 'till' }, 'ended');
  await change('rename', { name: '' });
  await project('set', { name: 'Store' });
  await project('add_track', { project: 'Store', name: 'Stock' });
  await project('set_track', { project: 'Store', track: 'Till', status: 'done' });
  assert.deepEqual(said(view.list('lead')), [
    ['Changed the track “Till” of Store', ['Status: active'], ['Status: done']],
    ['Added a track to Store', [], ['Name: Stock']],
    ['Changed the project Store', ['Name: Shop'], ['Name: Store']],
    ['Renamed the session “Title of neighbour”', ['Name: Tidy up'], ['Name: its own title']],
    ['Moved the session “Old work”', ['Project: App', 'Track: none'], ['Project: Store', 'Track: Till']],
    ['Archived the session “Old work”', ['Archived: no'], ['Archived: yes']],
    ['Pinned the session “Title of neighbour”', ['Pinned: no'], ['Pinned: yes']],
    ['Renamed the session “Title of neighbour”', ['Name: its own title'], ['Name: Tidy up']],
  ]);
  assert.deepEqual(
    view.list('lead').map((row) => [row.canUndo, row.undoneAt]),
    Array(8).fill([true, null]),
  );
  assert.deepEqual(view.sessions(), ['lead']);
  assert.deepEqual(view.list('nobody'), []);
});

test('what is gone or has no name is still told, and what the user confirmed has no undo', () => {
  const { world, view } = setup();
  world.changes.record({
    sessionId: 'lead',
    projectId: 'app',
    tool: 'update_sessions',
    op: 'move',
    targetType: 'session',
    targetId: 'neighbour',
    targetProjectId: 'gone',
    before: { projectId: null, trackId: null },
    after: { projectId: 'gone', trackId: 'lost' },
    confirmed: true,
  });
  world.changes.record({
    sessionId: 'lead',
    projectId: 'app',
    tool: 'update_project',
    op: 'set',
    targetType: 'project',
    targetId: 'gone',
    targetProjectId: 'gone',
    before: { snoozedUntil: '2099-01-02T03:04:00.000Z' },
    after: { status: 'done' },
  });
  world.changes.record({
    sessionId: 'lead',
    projectId: 'app',
    tool: 'update_project',
    op: 'set_track',
    targetType: 'track',
    targetId: 'lost',
    targetProjectId: 'gone',
    before: { status: 'active' },
    after: { status: 'done' },
  });
  world.changes.record({
    sessionId: 'lead',
    projectId: 'app',
    tool: 'update_sessions',
    op: 'archive',
    targetType: 'session',
    targetId: '5b0c-no-title-yet',
    targetProjectId: 'app',
    before: { archived: false },
    after: { archived: true },
  });
  const [unnamed, track, project, move] = view.list('lead');
  assert.equal(unnamed.what, 'Archived a session');
  assert.equal(track.what, 'Changed a deleted track of a deleted project');
  assert.equal(project.what, 'Changed a deleted project');
  assert.deepEqual(project.before, ['Snoozed until: 2099-01-02T03:04:00.000Z']);
  assert.deepEqual(move.before, ['Project: none', 'Track: none']);
  assert.deepEqual(move.after, ['Project: a deleted project', 'Track: a deleted track']);
  assert.equal(move.canUndo, false);
});

test('the user undoes a change, once, and is told why one cannot be', async () => {
  const { world, view, change } = setup();
  await change('rename', { name: 'Tidy up' });
  await change('star');
  const [star, rename] = view.list('lead');
  world.rows.get('neighbour').name = 'Mine';
  assert.deepEqual(await view.undo('lead', rename.id), { ok: false, error: CHANGED });
  assert.deepEqual(await view.undo('lead', star.id), { ok: true });
  assert.equal(world.rows.get('neighbour').starred, 0);
  assert.equal(view.list('lead')[0].canUndo, false);
  assert.ok(view.list('lead')[0].undoneAt > 0);
  assert.deepEqual(await view.undo('lead', star.id), { ok: false, error: 'That change is already undone.' });
  assert.deepEqual(await view.undo('child', rename.id), { ok: false, error: 'There is no change of yours with this id.' });
});

test('the user may reopen what has scheduled tasks, which no session may by undoing', async () => {
  const { world, view, project, refused } = setup();
  world.schedules = [{ id: 's', projectId: 'shop', trackId: null, enabled: true }];
  const { changeId } = await project('set', { status: 'done' });
  assert.match(await refused('undo_change', {}), /the user must say yes to it: use update_project/);
  assert.deepEqual(await view.undo('lead', changeId), { ok: true });
  assert.equal(world.projects.find((row) => row.id === 'shop').status, 'active');
});

test('the user is told to stop what runs, not to ask the user', async () => {
  const { world, view, project } = setup();
  world.projects.find((row) => row.id === 'shop').status = 'done';
  const { changeId } = await project('set', { status: 'active' });
  addSession(world, 'worker', { project: 'shop' });
  assert.deepEqual(await view.undo('lead', changeId), { ok: false, error: '1 session of Shop is running, so it stays open. Stop it first.' });
});

test('the three channels of the window', async () => {
  const handlers = {};
  const calls = [];
  registerSessionChanges(
    {
      handle: (channel, run) => {
        handlers[channel] = run;
      },
    },
    {
      sessions: () => ['lead'],
      list: (id) => [id],
      undo: async (...args) => {
        calls.push(args);
        return { ok: true };
      },
    },
  );
  assert.deepEqual(Object.keys(handlers), ['get-changed-sessions', 'get-session-changes', 'undo-session-change']);
  assert.deepEqual(handlers['get-changed-sessions']({}), ['lead']);
  assert.deepEqual(handlers['get-session-changes']({}, 'lead'), ['lead']);
  assert.deepEqual(await handlers['undo-session-change']({}, 'lead', 3), { ok: true });
  assert.deepEqual(calls, [['lead', 3]]);
});

test('the colour and the place of a star are kept for the undo and not shown', async () => {
  const { world, view, change } = setup();
  Object.assign(world.rows.get('neighbour'), { starred: 1, starTint: 4, pinRank: 1 });
  await change('unstar');
  assert.deepEqual(said(view.list('lead'))[0].slice(1), [['Pinned: yes'], ['Pinned: no']]);
});

test('what was done to a task, a schedule or folders is told in words, and what cannot be undone has no undo', () => {
  const { world, view } = setup();
  world.changes ??= require('../testing/manage-app').lazyChanges()();
  const base = { sessionId: 'lead', projectId: null, targetType: 'schedule', targetId: 's', targetProjectId: 'shop', before: {}, after: { name: 'Digest' } };
  const add = (more) => world.changes.record({ ...base, tool: 't', ...more });
  add({ op: 'disable_schedule', before: { enabled: true }, after: { name: 'Digest', enabled: false } });
  add({ op: 'start_task', targetType: 'task', targetId: 'dev', after: { name: 'dev' }, confirmed: false });
  add({ op: 'create_project', targetType: 'project', targetId: 'shop', after: { folders: ['/a', '/b'] }, confirmed: true });
  add({ op: 'attach_folder', targetType: 'project', targetId: 'shop', after: { folders: ['/c'] }, confirmed: true });
  add({ op: 'detach_folder', targetType: 'project', targetId: 'shop', before: { folders: ['/d'] }, after: {}, confirmed: true });
  const rows = view.list('lead');
  assert.deepEqual(
    rows.map((row) => [row.what, row.canUndo]),
    [
      ['Detached folders from Shop', false],
      ['Attached folders to Shop', false],
      ['Created the project Shop', false],
      ['Started the task “dev”', false],
      ['Turned off the scheduled task “Digest”', true],
    ],
  );
  assert.deepEqual([rows[0].before, rows[1].after, rows[4].before], [['Folders: /d'], ['Folders: /c'], ['On: yes']]);
});

test('a task turned off is turned on again by the user only', async () => {
  const { world, view, refused, use } = setup();
  world.handlers['update-schedule'] = (id, patch) => {
    Object.assign(world.schedules[0], patch);
    return { ok: true };
  };
  world.schedules = [{ id: 's', name: 'Digest', prompt: 'x', projectId: 'app', trackId: null, every: 'hour', enabled: true, sessionConfig: {} }];
  const { changeId } = await use('update_schedules', { op: 'disable', id: 's' });
  assert.equal(await refused('undo_change', {}), 'Turning a scheduled task on needs the user: use update_schedules with "enable".');
  world.handlers['update-schedule'] = () => ({ error: 'Not saved.' });
  assert.deepEqual(await view.undo('lead', changeId), { ok: false, error: 'Not saved.' });
  world.schedules[0].enabled = true;
  assert.deepEqual(await view.undo('lead', changeId), { ok: false, error: 'It was changed since, so it is left as it is.' });
  world.schedules[0].enabled = false;
  world.handlers['update-schedule'] = () => ({ ok: true });
  assert.deepEqual(await view.undo('lead', changeId), { ok: true });
});
