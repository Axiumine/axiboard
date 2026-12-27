// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What plan-store.ts refuses and keeps as it was: the places an entry can be
// given, the ids and values a change names, the changes that change nothing,
// the rows the database may hold that the tools never write, and what the
// store does when it is given nothing but a database. test/plan-store.test.js
// has the changes that work.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { createPlanStore, PlanError, MAX_ENTRY_TEXT, MAX_OPS } = require(srcPaths.file('src/main/plan-store'));
const { makeMemoryPlanDb } = require('../testing/memory-plan-db');

const STAMP = '2026-12-12T10:00:00.000Z';

function counter(prefix = 'e') {
  let n = 0;
  return () => `${prefix}${++n}`;
}

function setup() {
  const db = makeMemoryPlanDb();
  const changes = [];
  const store = createPlanStore({ db, now: () => STAMP, newId: counter(), onChange: (id) => changes.push(id) });
  return { db, store, changes };
}

/** A row as the database keeps it, for the ones the store never writes itself. */
function entry(fields) {
  return { projectId: 'p', phaseId: null, position: 0, done: 0, createdAt: STAMP, createdBy: null, updatedAt: STAMP, updatedBy: null, deletedAt: null, archivedAt: null, ...fields };
}

/** The message of a refused batch. */
function refusal(store, ops) {
  const result = store.applyOps('p', ops);
  assert.equal(result.ok, false);
  return result.error;
}

const titles = (store) => store.snapshot('p').plan.phases.map((phase) => phase.title);

test('a store given only a database stamps with the clock, names with UUIDs and tells nobody', () => {
  const db = makeMemoryPlanDb();
  const store = createPlanStore({ db });
  const result = store.applyOps('p', [{ op: 'add_phase', text: 'Phase 1' }]);
  assert.equal(result.ok, true);
  assert.match(result.created[0], /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  const [row] = db.planRows.entries;
  assert.equal(new Date(row.createdAt).toISOString(), row.createdAt);
  assert.equal(MAX_ENTRY_TEXT, 2000);
  assert.equal(MAX_OPS, 200);
  assert.ok(new PlanError('no') instanceof Error);
});

test('an entry goes after a sibling named by its id or its ref, first for null or "", last when left out', () => {
  const { store } = setup();
  const result = store.applyOps('p', [
    { op: 'add_phase', text: 'A', ref: 'a' },
    { op: 'add_phase', text: 'B', ref: 'b' },
    { op: 'add_phase', text: 'C', after: 'a' },
    { op: 'add_phase', text: 'D', after: '' },
    { op: 'add_phase', text: 'E', after: null },
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual(titles(store), ['E', 'D', 'A', 'C', 'B']);
  assert.equal(store.applyOps('p', [{ op: 'add_phase', text: 'F', after: result.ids.b }]).ok, true);
  assert.deepEqual(titles(store), ['E', 'D', 'A', 'C', 'B', 'F']);
  assert.equal(refusal(store, [{ op: 'add_todo', text: 'x', after: 'nope' }]), '"after": nope is not in the same list.');
});

test('a change that names no entry, or one that is not there, is refused', () => {
  const { store } = setup();
  store.applyOps('p', [
    { op: 'add_phase', text: 'Phase', ref: 'ph' },
    { op: 'add_todo', text: 'Todo', ref: 'td' },
  ]);
  const [phase] = store.snapshot('p').plan.phases;
  assert.match(refusal(store, [{ op: 'set_done', done: true }]), /"id" must be the id of a phase, an item or a todo/);
  assert.match(refusal(store, [{ op: 'set_done', id: 7, done: true }]), /"id" must be the id of a phase, an item or a todo/);
  assert.match(refusal(store, [{ op: 'set_done', id: 'ghost', done: true }]), /"id": there is no ghost in this plan/);
  assert.match(refusal(store, [{ op: 'restore' }]), /"id" must be the id of a deleted phase, item or todo/);
  assert.match(refusal(store, [{ op: 'restore', id: 'ghost' }]), /"id": there is no ghost in this plan/);
  assert.match(refusal(store, [{ op: 'set_done', id: phase.id, done: 'yes' }]), /"done" must be true or false/);
  assert.match(refusal(store, [{ op: 'add_todo', text: 42 }]), /"text" must be text/);
  assert.equal(store.snapshot('p').todos.length, 1);
});

test('a phase is a phase, a todo does not change phase, and a deleted entry is not changed', () => {
  const { store } = setup();
  store.applyOps('p', [
    { op: 'add_phase', text: 'Phase' },
    { op: 'add_todo', text: 'Todo' },
  ]);
  const { plan, todos } = store.snapshot('p');
  const phaseId = plan.phases[0].id;
  assert.equal(refusal(store, [{ op: 'add_item', phase: todos[0].id, text: 'Item' }]), `"phase": ${todos[0].id} is not a phase.`);
  assert.match(refusal(store, [{ op: 'move', id: todos[0].id, phase: phaseId }]), /Only an item moves to another phase/);
  assert.equal(store.applyOps('p', [{ op: 'delete', id: todos[0].id }]).ok, true);
  assert.equal(refusal(store, [{ op: 'set_done', id: todos[0].id, done: true }]), `"id": ${todos[0].id} is deleted.`);
});

test('a change that is not an object, and too many changes at once, are refused', () => {
  const { store } = setup();
  assert.equal(refusal(store, [null]), 'Each change must be an object.');
  assert.equal(refusal(store, ['delete']), 'Each change must be an object.');
  const many = Array.from({ length: MAX_OPS + 1 }, () => ({ op: 'add_todo', text: 'Again' }));
  assert.equal(refusal(store, many), `At most ${MAX_OPS} changes at a time.`);
  assert.equal(store.snapshot('p').todos.length, 0);
});

test('ticking, writing or restoring what is already so changes nothing and tells nobody', () => {
  const { store, changes } = setup();
  store.applyOps('p', [
    { op: 'add_phase', text: 'Phase' },
    { op: 'add_todo', text: 'Todo' },
  ]);
  const { plan, todos } = store.snapshot('p');
  changes.length = 0;
  const same = [
    { op: 'set_done', id: todos[0].id, done: false },
    { op: 'set_text', id: todos[0].id, text: 'Todo' },
    { op: 'restore', id: plan.phases[0].id },
  ];
  assert.deepEqual(store.applyOps('p', same), { ok: true, changed: false, ids: {}, created: [], previous: {} });
  assert.deepEqual(changes, []);
});

test('a phase made and deleted by the same call leaves nothing, and its items need it to come back', () => {
  const { store } = setup();
  assert.equal(
    store.applyOps('p', [
      { op: 'add_phase', text: 'Passing', ref: 'x' },
      { op: 'delete', id: 'x' },
    ]).ok,
    true,
  );
  assert.deepEqual(titles(store), []);
  store.applyOps('p', [
    { op: 'add_phase', text: 'Phase', ref: 'ph' },
    { op: 'add_item', phase: 'ph', text: 'Item' },
  ]);
  const [phase] = store.snapshot('p').plan.phases;
  const [item] = phase.items;
  store.applyOps('p', [{ op: 'delete', id: phase.id }]);
  assert.match(refusal(store, [{ op: 'restore', id: item.id }]), /Its phase is deleted: restore the phase first/);
  assert.equal(store.applyOps('p', [{ op: 'restore', id: phase.id }]).ok, true);
  assert.deepEqual(
    store.snapshot('p').plan.phases[0].items.map((i) => i.text),
    ['Item'],
  );
});

test('an item with no phase, which only a damaged database holds, can still be ticked and opened', () => {
  const { db, store } = setup();
  db.insertPlanEntry(entry({ id: 'lost', kind: 'item', text: 'Lost' }));
  assert.equal(store.applyOps('p', [{ op: 'set_done', id: 'lost', done: true }]).ok, true);
  assert.equal(db.planRows.entries[0].done, 1);
  assert.equal(store.applyOps('p', [{ op: 'set_done', id: 'lost', done: false }]).ok, true);
  assert.equal(db.planRows.entries[0].done, 0);
  assert.deepEqual(titles(store), []);
});

test('entries that share a place and a moment are read in the order of their ids', () => {
  const { db, store } = setup();
  db.insertPlanEntry(entry({ id: 'b', kind: 'todo', text: 'Second by id' }));
  db.insertPlanEntry(entry({ id: 'a', kind: 'todo', text: 'First by id' }));
  db.insertPlanEntry(entry({ id: 'c', kind: 'todo', text: 'Earlier', createdAt: '2026-12-12T09:00:00.000Z' }));
  assert.deepEqual(
    store.snapshot('p').todos.map((todo) => todo.text),
    ['Earlier', 'First by id', 'Second by id'],
  );
});

test('entryAtLine names the entry on a line of the tracker or the todos, and none for any other line or list', () => {
  const { store } = setup();
  store.applyOps('p', [
    { op: 'add_phase', text: 'Phase' },
    { op: 'add_todo', text: 'Todo' },
  ]);
  const { plan, todos } = store.snapshot('p');
  assert.equal(store.entryAtLine('p', 'plan', plan.phases[0].line), plan.phases[0].id);
  assert.equal(store.entryAtLine('p', 'todos', todos[0].line), todos[0].id);
  assert.equal(store.entryAtLine('p', 'notes', 0), null);
  assert.equal(store.entryAtLine('p', 'plan', 99), null);
  assert.equal(store.entryAtLine('p', 'plan', 0.5), null);
  assert.equal(store.entryAtLine('p', 'plan', '0'), null);
});

test('a failure that is not a refusal is thrown again, and the changes before it are undone', () => {
  const { db, store, changes } = setup();
  const insert = db.insertPlanEntry;
  let inserted = 0;
  db.insertPlanEntry = (row) => {
    if (++inserted > 1) throw new Error('disk full');
    insert(row);
  };
  assert.throws(
    () =>
      store.applyOps('p', [
        { op: 'add_todo', text: 'One' },
        { op: 'add_todo', text: 'Two' },
      ]),
    /disk full/,
  );
  assert.equal(db.planRows.entries.length, 0);
  assert.deepEqual(changes, []);
});

test('revisions lists the last versions of the text, newest first, as many as asked', () => {
  const { store } = setup();
  assert.deepEqual(store.revisions('p'), []);
  assert.equal(store.clearText('p'), 1);
  assert.equal(store.clearText('p', 'session-1'), 2);
  assert.deepEqual(
    store.revisions('p').map((r) => [r.revision, r.by]),
    [
      [2, 'session-1'],
      [1, null],
    ],
  );
  assert.deepEqual(
    store.revisions('p', 1).map((r) => r.revision),
    [2],
  );
});
