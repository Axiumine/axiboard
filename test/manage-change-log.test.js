// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The log of what sessions changed in Axiboard (src/main/manage/change-log.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { ChangeLog, changesAbout, forgetChanges } = require(paths.file('src/main/manage/change-log'));

const DAY = 24 * 60 * 60 * 1000;
const change = (more = {}) => ({
  sessionId: 'a',
  projectId: 'p1',
  tool: 'update_sessions',
  op: 'rename',
  targetType: 'session',
  targetId: 's',
  targetProjectId: 'p1',
  before: { name: null },
  after: { name: 'New' },
  ...more,
});

test('a change is kept with when, who, what and the two values', () => {
  const log = new ChangeLog(memoryDatabase(), () => 1000);
  const id = log.record(change());
  assert.deepEqual(log.get(id), { id, at: 1000, confirmed: false, undoneAt: null, ...change() });
  assert.equal(log.get(id + 1), null);
  const bare = log.record(change({ before: {}, confirmed: true, projectId: null, targetProjectId: null }));
  assert.deepEqual([log.get(bare).before, log.get(bare).projectId, log.get(bare).confirmed], [{}, null, true]);
});

test('the last change of a session is the newest that is not undone', () => {
  const log = new ChangeLog(memoryDatabase(), () => 1000);
  assert.equal(log.last('a'), null);
  const first = log.record(change());
  const second = log.record(change());
  log.record(change({ sessionId: 'b' }));
  assert.equal(log.last('a').id, second);
  log.markUndone(second);
  assert.equal(log.get(second).undoneAt, 1000);
  assert.equal(log.last('a').id, first);
});

test('a session that changes its id keeps what it did; what was done to it follows only when that moved with it', () => {
  const log = new ChangeLog(memoryDatabase());
  const mine = log.record(change());
  const onIt = log.record(change({ sessionId: 'b', targetId: 'a' }));
  const project = log.record(change({ targetType: 'project', targetId: 'a' }));
  log.rekey('a', 'y', false);
  assert.deepEqual([log.get(mine).sessionId, log.get(onIt).targetId], ['y', 'a'], 'a branch leaves the old conversation as it was');
  log.rekey('y', 'a', false);
  log.rekey('a', 'z', true);
  assert.equal(log.get(mine).sessionId, 'z');
  assert.equal(log.get(onIt).targetId, 'z');
  assert.equal(log.get(project).targetId, 'a');
});

test('what is older than 90 days goes, at a start and at a new change', () => {
  const database = memoryDatabase();
  let now = 1000;
  const log = new ChangeLog(database, () => now);
  const old = log.record(change());
  now += 90 * DAY;
  const kept = log.record(change());
  assert.ok(log.get(old), '90 days is not yet older');
  now += 1;
  log.record(change());
  assert.equal(log.get(old), null);
  now += 90 * DAY;
  assert.equal(new ChangeLog(database, () => now).get(kept), null);
});

test('a project that is deleted takes what its sessions did and what was done to it', () => {
  const database = memoryDatabase();
  forgetChanges(database, 'p1', []); // before anything was ever recorded
  const log = new ChangeLog(database);
  const other = { projectId: 'p2', targetProjectId: 'p2' };
  const gone = [change({ targetProjectId: 'p2' }), change({ projectId: 'p2' }), change({ ...other, targetId: 'mine' }), change({ ...other, sessionId: 'mine' })].map((row) => log.record(row));
  const stays = [change(other), change({ ...other, targetType: 'project', targetId: 'mine' })].map((row) => log.record(row));
  forgetChanges(database, 'p1', ['mine']);
  assert.deepEqual(
    gone.map((id) => log.get(id)),
    [null, null, null, null],
  );
  assert.ok(stays.every((id) => log.get(id)));
});

test('it lists what a session changed, names the sessions that changed something, and says when that moves', () => {
  let told = 0;
  const changes = new ChangeLog(memoryDatabase(), Date.now, () => {
    told += 1;
  });
  const entry = { sessionId: 'a', projectId: null, tool: 't', op: 'star', targetType: 'session', targetId: 'x', targetProjectId: null, before: {}, after: {} };
  const first = changes.record(entry);
  const second = changes.record(entry);
  changes.record({ ...entry, sessionId: 'b' });
  assert.deepEqual(changes.sessions().toSorted(), ['a', 'b']);
  assert.deepEqual(
    changes.of('a').map((change) => change.id),
    [second, first],
  );
  assert.equal(told, 3);
  changes.markUndone(first);
  changes.rekey('b', 'c', false);
  assert.equal(told, 5);
  changes.rekey('nobody', 'other', true);
  assert.equal(told, 5);
});

test('the last changes about a project are those made to it and by its sessions, the newest first', () => {
  const database = memoryDatabase();
  assert.deepEqual(changesAbout(database, 'p1', 5), [], 'before any was kept');
  const log = new ChangeLog(database, () => 1000);
  const mine = log.record(change());
  const toMine = log.record(change({ projectId: 'p2' }));
  const byMine = log.record(change({ targetProjectId: null }));
  log.record(change({ projectId: 'p2', targetProjectId: 'p2' }));
  assert.deepEqual(
    changesAbout(database, 'p1', 5).map(({ id }) => id),
    [byMine, toMine, mine],
  );
  assert.deepEqual(changesAbout(database, 'p1', 1), [log.get(byMine)]);
});
