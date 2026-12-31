// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When each phase, item and todo was closed, and by whom (src/main/plan-marks.ts), on the app's own database: what the plan
// store writes, a database of an older version, and one that an older version writes to after.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { file, underElectron } = require('../testing/electron-db');
const paths = require('../testing/paths');

const { entryNamed, isSession, marksOf } = require(paths.file('src/main/plan-marks'));

const SETUP = `
  const { createPlanStore } = require(${file('src/main/plan-store')});
  const { keepPlanMarks, rekeyPlanMarks } = require(${file('src/main/plan-marks')});
  let now = 't0';
  const store = createPlanStore({ db, now: () => now });
  db.insertProject({ id: 'p1', name: 'P1', slug: 'p1', root: '/work/p1', created: 'c', modified: 'c' });
  const apply = (at, by, ...ops) => {
    now = at;
    const result = store.applyOps('p1', ops, by);
    assert.equal(result.ok, true, result.error);
    return result.ids;
  };
  /** What a row keeps of its end: [doneAt, doneBy]. */
  const endOf = id => Object.values(database.prepare('SELECT doneAt, doneBy FROM plan_entries WHERE id = ?').get(id));
  const sql = (text, ...values) => database.prepare(text).run(...values);
  const COLUMNS = 'id, projectId, kind, phaseId, position, text, done, createdAt, updatedAt';
  /** An entry as a version without the marks writes it. */
  const insert = (id, kind, phaseId, done) => sql('INSERT INTO plan_entries (' + COLUMNS + ') VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)', id, 'p1', kind, phaseId, id, done, 'c', 'c');
  const triggers = () => database.prepare("SELECT name FROM sqlite_schema WHERE type = 'trigger' AND name LIKE 'plan%' ORDER BY name").all().map(({ name }) => name);
  const datesSince = id => database.prepare('SELECT planDatesSince FROM projects WHERE id = ?').get(id).planDatesSince;
`;
const onDatabase = (script) => underElectron(`${SETUP}\n${script}`);

test('on the database', { concurrency: 2 }, async (t) => {
  await Promise.all([
    t.test('what is closed takes the time and who closed it; opened again it loses both, and other changes leave them', () =>
      onDatabase(`
      const { a, one, two, todo } = apply('t1', 's1', { op: 'add_phase', text: 'A', ref: 'a' }, { op: 'add_item', phase: 'a', text: 'One', ref: 'one' }, { op: 'add_item', phase: 'a', text: 'Two', done: true, ref: 'two' }, { op: 'add_todo', text: 'Later', ref: 'todo' });
      assert.deepEqual([a, one, two, todo].map(endOf), [[null, null], [null, null], ['t1', 's1'], [null, null]]);
      apply('t2', null, { op: 'set_done', id: one, done: true }, { op: 'set_done', id: todo, done: true });
      assert.deepEqual([a, one, two, todo].map(endOf), [['t2', null], ['t2', null], ['t1', 's1'], ['t2', null]], 'the last item closes its phase');
      const { items, ...phase } = store.snapshot('p1').plan.phases[0];
      assert.deepEqual([phase.doneAt, phase.doneBy, items.map(({ doneAt, doneBy }) => [doneAt, doneBy])], ['t2', null, [['t2', null], ['t1', 's1']]]);
      apply('t3', 's2', { op: 'set_text', id: one, text: 'First' }, { op: 'move', id: two, after: null }, { op: 'set_text', id: a, text: 'B' });
      assert.deepEqual([a, one, two].map(endOf), [['t2', null], ['t2', null], ['t1', 's1']], 'a name and a place change no date');
      apply('t4', 's2', { op: 'set_done', id: one, done: false });
      assert.deepEqual([a, one, two].map(endOf), [[null, null], [null, null], ['t1', 's1']]);
      apply('t5', 'factory', { op: 'set_done', id: one, done: true });
      assert.deepEqual([a, one].map(endOf), [['t5', 'factory'], ['t5', 'factory']]);
      // Opened and closed again by the same changes: nothing new was closed.
      apply('t6', 's3', { op: 'set_done', id: one, done: false }, { op: 'set_done', id: one, done: true });
      assert.deepEqual([a, one].map(endOf), [['t5', 'factory'], ['t5', 'factory']]);
      assert.equal(rekeyPlanMarks(database, 's1', 's9'), 1);
      assert.deepEqual(endOf(two), ['t1', 's9']);
    `),
    ),
    t.test('an item that is deleted and comes back closes its phase with the last date of its items', () =>
      onDatabase(`
      const { a, one, two } = apply('t1', 's1', { op: 'add_phase', text: 'A', ref: 'a' }, { op: 'add_item', phase: 'a', text: 'One', done: true, ref: 'one' }, { op: 'add_item', phase: 'a', text: 'Two', ref: 'two' });
      apply('t2', 's2', { op: 'set_done', id: two, done: true });
      insert('undated', 'item', a, 1); // done before the dates were kept
      apply('t3', 's3', { op: 'delete', id: one }, { op: 'delete', id: two }, { op: 'delete', id: 'undated' });
      assert.deepEqual([a, one, two].map(endOf), [[null, null], ['t1', 's1'], ['t2', 's2']], 'a phase without items is not done');
      apply('t4', 's4', { op: 'restore', id: two }, { op: 'restore', id: one }, { op: 'restore', id: 'undated' });
      assert.deepEqual([a, one, two, 'undated'].map(endOf), [['t2', 's2'], ['t1', 's1'], ['t2', 's2'], [null, null]]);
      apply('t5', 's5', { op: 'delete', id: a });
      apply('t6', 's5', { op: 'restore', id: a });
      assert.deepEqual([a, one, two].map(endOf), [['t2', 's2'], ['t1', 's1'], ['t2', 's2']]);
    `),
    ),
    t.test('a phase that stays done keeps its date when something is added, moved or restored in it', () =>
      onDatabase(`
      const { a, b, one, two, gone } = apply('t1', 's1', { op: 'add_phase', text: 'A', ref: 'a' }, { op: 'add_item', phase: 'a', text: 'One', done: true, ref: 'one' }, { op: 'add_item', phase: 'a', text: 'Gone', done: true, ref: 'gone' },
        { op: 'add_phase', text: 'B', ref: 'b' }, { op: 'add_item', phase: 'b', text: 'Two', done: true, ref: 'two' }, { op: 'add_item', phase: 'b', text: 'Three' });
      apply('t2', 's2', { op: 'delete', id: gone });
      apply('t3', 's2', { op: 'restore', id: gone }, { op: 'move', id: two, phase: a }, { op: 'add_item', phase: a, text: 'Four', done: true });
      assert.deepEqual([a, two, b].map(endOf), [['t1', 's1'], ['t1', 's1'], [null, null]]);
      // An open item that is added and closed at once goes through the trigger: the date is written back.
      const { five } = apply('t4', 's2', { op: 'add_item', phase: a, text: 'Five', ref: 'five' }, { op: 'set_done', id: 'five', done: true });
      assert.deepEqual([a, five].map(endOf), [['t1', 's1'], ['t4', 's2']]);
    `),
    ),
    t.test('what is read from a file that no session wrote was done nobody knows when', () =>
      onDatabase(`
      const read = by => store.importOps('p1', [{ op: 'add_todo', text: 'Old', done: true, ref: 'old' }], by).ids.old;
      const [old, written] = [read(null), read('s1')];
      assert.deepEqual([endOf(old), endOf(written)], [[null, null], ['t0', 's1']]);
      const told = new Map(store.snapshot('p1').todos.map(todo => [todo.id, todo]));
      assert.deepEqual([told.get(old).done, 'doneAt' in told.get(old), told.get(written).doneAt], [true, false, 't0']);
    `),
    ),
    t.test('a database of an older version gets the columns and the rules, once; what was closed before has no date', () =>
      onDatabase(`
      const names = ['plan_entries_added', 'plan_entries_placed', 'plan_entries_reopened'];
      assert.deepEqual(triggers(), names);
      // Taken back to what it was before the dates.
      for (const name of names) database.exec('DROP TRIGGER ' + name);
      for (const [table, column] of [['plan_entries', 'doneAt'], ['plan_entries', 'doneBy'], ['projects', 'planDatesSince']]) database.exec('ALTER TABLE ' + table + ' DROP COLUMN ' + column);
      insert('old', 'todo', null, 1);
      sql("UPDATE projects SET planStore = 'db'");
      keepPlanMarks(database, 'first');
      assert.deepEqual([triggers(), endOf('old'), datesSince('p1')], [names, [null, null], 'first']);
      const written = database.prepare('SELECT total_changes() AS n').get().n;
      const version = database.pragma('schema_version', { simple: true });
      keepPlanMarks(database, 'second');
      assert.deepEqual([database.prepare('SELECT total_changes() AS n').get().n, database.pragma('schema_version', { simple: true }), datesSince('p1')], [written, version, 'first'], 'a second start writes nothing');
      // The columns are there, a rule is not.
      database.exec('DROP TRIGGER plan_entries_placed');
      keepPlanMarks(database);
      assert.deepEqual(triggers(), names);
      // A plan that is moved into the database later has its dates from then.
      db.insertProject({ id: 'p2', name: 'P2', slug: 'p2', root: '/work/p2', created: 'c', modified: 'c' });
      keepPlanMarks(database, 'third');
      assert.equal(datesSince('p2'), null, 'its plan is still in files');
      db.setProjectPlanStore('p2', 'db');
      const since = datesSince('p2');
      assert.match(since, /^\\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z$/);
      db.setProjectPlanStore('p2', 'db');
      assert.equal(datesSince('p2'), since);
    `),
    ),
    t.test('two connections that start together both find it whole', () =>
      onDatabase(`
      const Sqlite = require('better-sqlite3');
      const { Worker } = require('node:worker_threads');
      for (const name of triggers()) database.exec('DROP TRIGGER ' + name);
      database.exec('ALTER TABLE plan_entries DROP COLUMN doneBy');
      const second = new Sqlite(database.name, { timeout: 5000 });
      // The other one is at it when this one has seen that something is missing.
      const { prepare } = second;
      let isFirst = true;
      second.prepare = (text) => {
        const statement = prepare.call(second, text);
        if (isFirst && text.startsWith('SELECT name FROM sqlite_schema')) { isFirst = false; keepPlanMarks(database); }
        return statement;
      };
      keepPlanMarks(second);
      assert.equal(triggers().length, 3);
      second.close();
    `),
    ),
    t.test('an older version that writes after: what it closes has no date, what it opens loses its own', () =>
      onDatabase(`
      const { a, one, two, ticked, only } = apply('t1', 's1', { op: 'add_phase', text: 'A', ref: 'a' }, { op: 'add_item', phase: 'a', text: 'One', done: true, ref: 'one' }, { op: 'add_item', phase: 'a', text: 'Two', done: true, ref: 'two' },
        { op: 'add_phase', text: 'Ticked', done: true, ref: 'ticked' }, { op: 'add_item', phase: 'ticked', text: 'Only', done: true, ref: 'only' });
      const all = () => [a, one, ticked].map(id => endOf(id)[0]);
      const back = () => sql('UPDATE plan_entries SET doneAt = ? WHERE id IN (?, ?)', 't1', a, one);
      assert.deepEqual(all(), ['t1', 't1', 't1']);
      sql('UPDATE plan_entries SET done = 0 WHERE id = ?', one);
      assert.deepEqual(all(), [null, null, 't1']);
      sql('UPDATE plan_entries SET done = 1 WHERE id = ?', one);
      assert.deepEqual(all(), [null, null, 't1'], 'closed by it: nobody knows when');
      back();
      insert('closed', 'item', a, 1);
      assert.deepEqual(all(), ['t1', 't1', 't1']);
      insert('open', 'item', a, 0);
      assert.deepEqual(all(), [null, 't1', 't1'], 'an open item is added');
      sql("UPDATE plan_entries SET phaseId = ?, deletedAt = 'd' WHERE id = 'open'", ticked);
      back();
      sql("UPDATE plan_entries SET deletedAt = NULL WHERE id = 'open'");
      assert.deepEqual(all(), ['t1', 't1', 't1'], 'a phase with a tick of its own is not touched');
      sql("UPDATE plan_entries SET phaseId = ? WHERE id = 'open'", a);
      assert.deepEqual(all(), [null, 't1', 't1'], 'moved into it');
      sql("UPDATE plan_entries SET deletedAt = 'd' WHERE id = 'open'");
      back();
      sql("UPDATE plan_entries SET deletedAt = NULL WHERE id = 'open'");
      assert.deepEqual(all(), [null, 't1', 't1'], 'restored');
      // Closed again by the new version, it has the new date and not the old one.
      apply('t8', 's8', { op: 'set_done', id: 'open', done: true });
      assert.deepEqual(endOf(a), ['t8', 's8']);
      sql('UPDATE plan_entries SET done = 0 WHERE id = ?', ticked);
      assert.deepEqual([endOf(ticked), endOf(only)], [[null, null], ['t1', 's1']]);
    `),
    ),
  ]);
});

test('what is told of an entry that is done; an app outside Axiboard is no session', () => {
  const row = { doneAt: 't', doneBy: null };
  assert.deepEqual([marksOf(row, true), marksOf(row, false), marksOf({ doneAt: null, doneBy: 's' }, true)], [{ doneAt: 't', doneBy: null }, {}, {}]);
  assert.deepEqual([isSession('s1'), isSession(null), isSession('client:7')], [true, false, false]);
});

test('the entry a session is started on, by the text it has now: one still open before one that is done', () => {
  const shot = {
    plan: {
      phases: [
        {
          id: 'a',
          title: 'Build',
          done: true,
          items: [
            { id: 'one', text: 'Test', done: true },
            { id: 'two', text: 'Test', done: false },
          ],
        },
        { id: 'b', title: 'Ship', done: false },
      ],
    },
    todos: [{ id: 'x', text: 'Test', done: true }],
  };
  const named = (from, text) => entryNamed(shot, from, text);
  assert.deepEqual([named('plan', 'Test'), named('plan', ' Build\n'), named('plan', 'Ship'), named('todos', 'Test'), named('todos', 'Ship'), named('notes', 'Test')], ['two', 'a', 'b', 'x', null, null]);
});
