// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The software factory in the database (src/main/factory/store.ts): jobs,
// events, settings and marks, on the in-memory database.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { FactoryStore } = require(paths.file('src/main/factory/store'));
const { defaultFactorySettings } = require(paths.file('src/common/factory/settings'));

const P = 'project-1';

function setup() {
  const db = memoryDatabase();
  let tick = 0;
  const store = new FactoryStore(db, { now: () => new Date(Date.UTC(2026, 11, 18, 10, 0, ++tick)) });
  return { db, store };
}

function job(seq, extra = {}) {
  return {
    id: `${String(seq).padStart(3, '0')}-job`,
    projectId: P,
    seq,
    stage: 'queued',
    createdAt: `2026-12-18T10:00:0${seq}.000Z`,
    updatedAt: `2026-12-18T10:00:0${seq}.000Z`,
    ...extra,
  };
}

test('a new store has no jobs, and the first number is 1', () => {
  const { store } = setup();
  assert.deepEqual(store.listJobs(P), []);
  assert.equal(store.getJob(P, 'x'), null);
  assert.equal(store.nextSeq(P), 1);
  assert.deepEqual(store.marks(P), []);
  assert.deepEqual(store.events(P, 'x'), []);
});

test('the store can be built twice on one database, with the default clock', () => {
  const { db, store } = setup();
  store.saveJob(job(1));
  const again = new FactoryStore(db);
  assert.equal(again.listJobs(P).length, 1);
  again.addEvent(P, 'a', 'start', null);
  assert.match(again.events(P, 'a')[0].at, /^\d{4}-\d\d-\d\dT/);
});

test('a job is saved whole, listed by number and found by id', () => {
  const { store } = setup();
  store.saveJob(job(2, { item: { title: 'Two', nested: [1, 2] } }));
  store.saveJob(job(1));
  store.saveJob({ ...job(1), id: 'other', projectId: 'project-2' });
  assert.deepEqual(
    store.listJobs(P).map(({ seq }) => seq),
    [1, 2],
  );
  assert.deepEqual(store.getJob(P, '002-job'), job(2, { item: { title: 'Two', nested: [1, 2] } }));
  assert.equal(store.getJob(P, 'other'), null);
  assert.equal(store.getJob('project-2', 'other').projectId, 'project-2');
});

test('saving a job again replaces it and keeps its columns in step', () => {
  const { db, store } = setup();
  store.saveJob(job(1));
  store.saveJob(job(1, { stage: 'build', updatedAt: '2026-12-18T11:00:00.000Z' }));
  assert.equal(store.listJobs(P).length, 1);
  assert.equal(store.getJob(P, '001-job').stage, 'build');
  const row = db.prepare('SELECT stage, updatedAt, seq FROM factory_jobs').get();
  assert.deepEqual({ ...row }, { stage: 'build', updatedAt: '2026-12-18T11:00:00.000Z', seq: 1 });
});

test('the next number is one after the highest, also after a gap', () => {
  const { store } = setup();
  store.saveJob(job(1));
  store.saveJob(job(5));
  assert.equal(store.nextSeq(P), 6);
  assert.equal(store.nextSeq('project-2'), 1);
});

test('a row with broken JSON is skipped in the list and is null for the job', () => {
  const { db, store } = setup();
  store.saveJob(job(1));
  store.saveJob(job(3));
  db.prepare("UPDATE factory_jobs SET data = '{broken' WHERE seq = 1").run();
  db.prepare("INSERT INTO factory_jobs (projectId, id, seq, stage, data, updatedAt) VALUES (?, 'scalar', 2, 'queued', '42', '')").run(P);
  db.prepare("INSERT INTO factory_jobs (projectId, id, seq, stage, data, updatedAt) VALUES (?, 'nothing', 4, 'queued', 'null', '')").run(P);
  assert.deepEqual(
    store.listJobs(P).map(({ seq }) => seq),
    [3],
  );
  assert.equal(store.getJob(P, '001-job'), null);
  assert.equal(store.getJob(P, 'scalar'), null);
  assert.equal(store.getJob(P, 'nothing'), null);
  assert.equal(store.getJob(P, '003-job').seq, 3);
  assert.equal(store.nextSeq(P), 5);
});

test('events come back oldest first, the last ones when there are many', () => {
  const { store } = setup();
  store.addEvent(P, 'a', 'stage', { from: 'queued', to: 'intake' });
  store.addEvent(P, 'a', 'cost', 0.5);
  store.addEvent(P, 'b', 'stage', 'other job');
  store.addEvent(P, 'a', 'note', undefined);
  store.addEvent(P, 'a', 'text', 'done');
  const all = store.events(P, 'a');
  assert.deepEqual(
    all.map(({ kind }) => kind),
    ['stage', 'cost', 'note', 'text'],
  );
  assert.deepEqual(all[0], { at: '2026-12-18T10:00:01.000Z', kind: 'stage', data: { from: 'queued', to: 'intake' } });
  assert.equal(all[2].data, null);
  assert.deepEqual(
    store.events(P, 'a', 2).map(({ kind }) => kind),
    ['note', 'text'],
  );
  assert.deepEqual(store.events('project-2', 'a'), []);
});

test('an event whose JSON is broken reads as null data', () => {
  const { db, store } = setup();
  db.prepare("INSERT INTO factory_events (projectId, jobId, at, kind, data) VALUES (?, 'a', 't', 'k', '{nope')").run(P);
  assert.deepEqual(store.events(P, 'a'), [{ at: 't', kind: 'k', data: null }]);
});

test('settings are the defaults until saved, and normalized both ways', () => {
  const { db, store } = setup();
  const normalized = { ...defaultFactorySettings(), autonomy: 'assisted' };
  assert.deepEqual(store.settings(P), normalized);
  const settings = { ...normalized, enabled: true, concurrency: 2, hours: { from: 8, to: 20 } };
  store.saveSettings(P, settings);
  assert.deepEqual(store.settings(P), settings);
  assert.deepEqual(store.settings('project-2'), normalized);
  store.saveSettings(P, { ...settings, concurrency: 99, stray: true });
  assert.equal(store.settings(P).concurrency, 8);
  assert.equal('stray' in JSON.parse(db.prepare('SELECT data FROM factory_settings').get().data), false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM factory_settings').get().n, 1);
  db.prepare("UPDATE factory_settings SET data = '{broken'").run();
  assert.deepEqual(store.settings(P), normalized);
  db.prepare('UPDATE factory_settings SET data = ?').run(JSON.stringify({ level: 'merge', concurrency: 40, junk: 1 }));
  assert.equal(store.settings(P).level, 'merge');
  assert.equal(store.settings(P).autonomy, 'merge', 'settings stored before the four levels get the autonomy their level stands for');
  assert.equal(store.settings(P).concurrency, 8);
});

test('marks are sorted, per project, and set or cleared', () => {
  const { store } = setup();
  store.setMark(P, 'todo:2', true);
  store.setMark(P, 'plan:b', true);
  store.setMark(P, 'issue:10', true);
  store.setMark(P, 'todo:2', true);
  store.setMark('project-2', 'todo:9', true);
  assert.deepEqual(store.marks(P), ['issue:10', 'plan:b', 'todo:2']);
  store.setMark(P, 'plan:b', false);
  store.setMark(P, 'never-set', false);
  assert.deepEqual(store.marks(P), ['issue:10', 'todo:2']);
  assert.deepEqual(store.marks('project-2'), ['todo:9']);
});

test('the last good usage reading of an account is kept as saved, and replaced by the next one', () => {
  const { db, store } = setup();
  assert.equal(store.quotaReading('/cfg/a'), undefined);
  store.saveQuotaReading('/cfg/a', { at: 5, reading: { weekPercent: 12 } });
  store.saveQuotaReading('/cfg/b', { at: 6 });
  assert.deepEqual(store.quotaReading('/cfg/a'), { at: 5, reading: { weekPercent: 12 } });
  store.saveQuotaReading('/cfg/a', { at: 9 });
  assert.deepEqual(store.quotaReading('/cfg/a'), { at: 9 });
  assert.deepEqual(store.quotaReading('/cfg/b'), { at: 6 });
  db.prepare("UPDATE factory_quota SET data = '{broken' WHERE key = ?").run('/cfg/b');
  assert.equal(store.quotaReading('/cfg/b'), undefined);
});

test('jobs started since a moment are counted by the time they left the queue', () => {
  const { db, store } = setup();
  store.saveJob(job(1, { startedAt: '2026-12-18T10:00:01.000Z' }));
  store.saveJob(job(2, { startedAt: '2026-12-18T10:00:02.000Z' }));
  store.saveJob(job(3, { startedAt: '2026-12-19T00:00:00.000Z' }));
  store.saveJob(job(4, { createdAt: '2026-12-20T00:00:00.000Z' }));
  store.saveJob({ ...job(1, { startedAt: '2026-12-18T10:00:01.000Z' }), id: 'other', projectId: 'project-2' });
  db.prepare("UPDATE factory_jobs SET data = '{broken' WHERE seq = 2").run();
  assert.equal(store.startedSince(P, '2026-12-18T00:00:00.000Z'), 2);
  assert.equal(store.startedSince(P, '2026-12-18T10:00:01.000Z'), 2);
  assert.equal(store.startedSince(P, '2026-12-18T10:00:01.001Z'), 1);
  assert.equal(store.startedSince(P, '2027-01-01T00:00:00.000Z'), 0);
  assert.equal(store.startedSince('nobody', '2000-01-01T00:00:00.000Z'), 0);
});

test('deleted jobs go with their events; their items stay known, and their numbers used', () => {
  const { store } = setup();
  for (const seq of [1, 2, 3]) {
    store.saveJob(job(seq, { item: { key: `todo:${seq}` } }));
    store.addEvent(P, `00${seq}-job`, 'k', null);
  }
  store.deleteJobs(P, store.listJobs(P).slice(1));
  assert.deepEqual(
    store.listJobs(P).map(({ seq }) => seq),
    [1],
  );
  assert.deepEqual([store.events(P, '001-job').length, store.events(P, '003-job').length], [1, 0]);
  assert.deepEqual(store.knownItems(P), ['todo:2', 'todo:3']);
  assert.equal(store.nextSeq(P), 4);
  // The same item again, with a later job that is deleted too: it is known by the higher number.
  store.saveJob(job(4, { item: { key: 'todo:2' } }));
  store.deleteJobs(P, [store.getJob(P, '004-job')]);
  assert.deepEqual([store.knownItems(P), store.nextSeq(P)], [['todo:2', 'todo:3'], 5]);
});

test('a project that is forgotten leaves nothing, and the others stay', () => {
  const { db, store } = setup();
  for (const projectId of [P, 'other']) {
    store.saveJob(job(1, { projectId, item: { key: 'todo:1' } }));
    store.saveJob(job(2, { projectId, item: { key: 'todo:2' } }));
    store.deleteJobs(projectId, [store.getJob(projectId, '002-job')]);
    store.addEvent(projectId, '001-job', 'k', null);
    store.saveSettings(projectId, defaultFactorySettings());
    store.setMark(projectId, 'todo:1', true);
  }
  store.forgetProject(P);
  for (const table of ['factory_jobs', 'factory_events', 'factory_settings', 'factory_marks', 'factory_known']) {
    assert.deepEqual(
      db
        .prepare(`SELECT projectId FROM ${table}`)
        .all()
        .map(({ projectId }) => projectId),
      ['other'],
      table,
    );
  }
});
