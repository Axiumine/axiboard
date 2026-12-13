// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan in the database (plan-store.ts) and its Markdown
// (plan-serializer.ts), against the in-memory tables of
// testing/memory-plan-db.js. test/plans-db.test.js runs the same store against
// db.ts's real tables; test/plan-migration.test.js the move of the files.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { parsePlan, parseTodos } = require(srcPaths.file('shared/src/plan-parser'));
const { renderTracker, renderTodos } = require(srcPaths.file('shared/src/plan-serializer'));
const { createPlanStore, hasBody } = require(srcPaths.file('src/main/plan-store'));
const { makeMemoryPlanDb } = require('../testing/memory-plan-db');

function clock(start = Date.parse('2026-12-12T10:00:00.000Z')) {
  let t = start;
  return () => new Date(t++).toISOString();
}

function counter(prefix = 'e') {
  let n = 0;
  return () => `${prefix}${++n}`;
}

function setup() {
  const projects = [];
  const links = [];
  const db = makeMemoryPlanDb({ projects: () => projects, links: () => links });
  db.getProject = (id) => projects.find(p => p.id === id) || null;
  db.listProjects = () => projects.map(p => ({ ...p }));
  const changes = [];
  const store = createPlanStore({ db, now: clock(), newId: counter(), onChange: id => changes.push(id) });
  return { db, store, projects, links, changes };
}

test('renderTracker and renderTodos are read back by the parser as they were written', () => {
  const phases = [
    { id: 'p1', text: 'Phase 1: Groundwork', done: null, items: [{ id: 'i1', text: 'Read the code', done: true }, { id: 'i2', text: 'Write it\nup', done: false }] },
    { id: 'p2', text: 'Phase 2: Ship', done: true, items: [] },
    { id: 'p3', text: 'Phase 3: Talk', done: false, items: [{ id: 'i3', text: 'Call', done: false }] },
  ];
  const { text, ids } = renderTracker(phases, 'Demo plan tracker');
  const parsed = parsePlan(text);
  assert.deepEqual(parsed.phases.map(p => [p.title, p.headingDone, p.items.map(i => [i.text, i.done])]), [
    ['Phase 1: Groundwork', null, [['Read the code', true], ['Write it up', false]]],
    ['Phase 2: Ship', true, []],
    ['Phase 3: Talk', false, [['Call', false]]],
  ]);
  for (const phase of parsed.phases) {
    assert.equal(ids[phase.line], phases.find(p => p.text === phase.title).id);
    for (const item of phase.items) assert.ok(ids[item.line].startsWith('i'));
  }
  const todos = renderTodos([{ id: 't1', text: 'One', done: false }, { id: 't2', text: 'Two', done: true }], 'Demo todos');
  assert.deepEqual(parseTodos(todos.text).map(t => [t.text, t.done, todos.ids[t.line]]), [['One', false, 't1'], ['Two', true, 't2']]);
  assert.equal(renderTracker([]).text, '');
  assert.equal(renderTodos([]).text, '');
});

test('applyOps adds phases with items, todos, ticks, edits, moves, deletes and restores, and the snapshot has the old shape', () => {
  const { store, links, changes } = setup();
  const added = store.applyOps('p', [
    { op: 'add_phase', text: 'Phase 1: Build', ref: 'a' },
    { op: 'add_item', phase: 'a', text: 'Tables' },
    { op: 'add_item', phase: 'a', text: 'Store', done: true },
    { op: 'add_phase', text: 'Phase 2: Ship', ref: 'b' },
    { op: 'add_todo', text: 'Ask about the icon' },
  ], 'session-1');
  assert.equal(added.ok, true);
  assert.equal(added.created.length, 5);
  assert.deepEqual(changes, ['p']);
  let shot = store.snapshot('p');
  assert.deepEqual(shot.plan.phases.map(p => [p.title, p.headingDone, p.ticked, p.done, p.items.map(i => i.text)]), [
    ['Phase 1: Build', null, 1, false, ['Tables', 'Store']],
    ['Phase 2: Ship', null, 0, false, []],
  ]);
  assert.equal(shot.plan.next.title, 'Phase 1: Build');
  assert.deepEqual(shot.todos.map(t => [t.text, t.done]), [['Ask about the icon', false]]);
  // The line is where the serializer writes the entry, and the parser agrees.
  const tracker = renderTracker(shot.plan.phases.map(p => ({ id: p.id, text: p.title, done: p.headingDone, items: p.items })));
  const parsed = parsePlan(tracker.text);
  assert.deepEqual(parsed.phases.map(p => p.line), shot.plan.phases.map(p => p.line));
  assert.deepEqual(parsed.phases[0].items.map(i => i.line), shot.plan.phases[0].items.map(i => i.line));
  // The tick of a session is credited to it, with the entry's id.
  assert.deepEqual(links.map(l => [l.file, l.itemText, l.sessionId, l.kind]), [['plan', 'Store', 'session-1', 'ticked']]);

  const [phase1, phase2] = shot.plan.phases;
  const [tables, storeItem] = phase1.items;
  assert.equal(store.applyOps('p', [
    { op: 'set_done', id: tables.id, done: true },
    { op: 'set_text', id: phase2.id, text: '  Phase 2: Release ' },
    { op: 'move', id: storeItem.id, after: null },
    { op: 'move', id: tables.id, phase: phase2.id },
  ]).ok, true);
  shot = store.snapshot('p');
  assert.deepEqual(shot.plan.phases.map(p => [p.title, p.items.map(i => i.text)]), [['Phase 1: Build', ['Store']], ['Phase 2: Release', ['Tables']]]);
  assert.equal(shot.plan.done, 2, 'each phase has all its items ticked');
  assert.equal(links.length, 1, "the user's ticks are not credited to a session");

  assert.equal(store.applyOps('p', [{ op: 'delete', id: phase1.id }]).ok, true);
  assert.deepEqual(store.snapshot('p').plan.phases.map(p => p.title), ['Phase 2: Release']);
  assert.equal(store.applyOps('p', [{ op: 'restore', id: phase1.id }]).ok, true);
  shot = store.snapshot('p');
  assert.deepEqual(shot.plan.phases.map(p => [p.title, p.items.map(i => i.text)]), [['Phase 1: Build', ['Store']], ['Phase 2: Release', ['Tables']]]);
});

test('a batch that fails changes nothing, and says why', () => {
  const { store, changes } = setup();
  store.applyOps('p', [{ op: 'add_todo', text: 'Keep me' }]);
  changes.length = 0;
  const result = store.applyOps('p', [{ op: 'add_todo', text: 'Gone with the batch' }, { op: 'set_done', id: 'nope', done: true }]);
  assert.equal(result.ok, false);
  assert.match(result.error, /no nope in this plan/);
  assert.deepEqual(store.snapshot('p').todos.map(t => t.text), ['Keep me']);
  assert.deepEqual(changes, []);
  assert.match(store.applyOps('p', [{ op: 'add_todo', text: '   ' }]).error, /blank/);
  assert.match(store.applyOps('p', [{ op: 'explode' }]).error, /Unknown change/);
  assert.match(store.applyOps('p', []).error, /nothing to change/);
});

test('changes made one after the other from stale reads are all kept', () => {
  const { store } = setup();
  store.applyOps('p', [{ op: 'add_phase', text: 'Phase 1', ref: 'a' }, { op: 'add_item', phase: 'a', text: 'One' }, { op: 'add_item', phase: 'a', text: 'Two' }]);
  // Two sessions read the plan, then each changes it: neither loses the other's change.
  const seenByA = store.snapshot('p');
  const seenByB = store.snapshot('p');
  store.applyOps('p', [{ op: 'set_done', id: seenByA.plan.phases[0].items[0].id, done: true }, { op: 'add_todo', text: 'From A' }], 'a');
  store.applyOps('p', [{ op: 'set_done', id: seenByB.plan.phases[0].items[1].id, done: true }, { op: 'add_todo', text: 'From B' }], 'b');
  const shot = store.snapshot('p');
  assert.deepEqual(shot.plan.phases[0].items.map(i => i.done), [true, true]);
  assert.deepEqual(shot.todos.map(t => t.text), ['From A', 'From B']);
});

test('the text: whole from its revision, one exact piece, or added at the end', () => {
  const { store, db } = setup();
  assert.deepEqual(store.readText('p'), { body: '', revision: 0 });
  assert.deepEqual(store.editText('p', { body: '# Plan\n\nStep one.\n', baseRevision: 0 }), { ok: true, revision: 1, changed: true });
  // A writer that read revision 0 does not overwrite revision 1.
  assert.deepEqual(store.editText('p', { body: 'stale', baseRevision: 0 }), { ok: false, conflict: true, revision: 1, body: '# Plan\n\nStep one.\n' });
  assert.deepEqual(store.editText('p', { oldText: 'Step one.', newText: 'Step one, done.' }, 's1'), { ok: true, revision: 2, changed: true });
  assert.match(store.editText('p', { oldText: 'missing', newText: 'x' }).error, /not in the plan/);
  store.editText('p', { append: 'Step two.' });
  assert.equal(store.readText('p').body, '# Plan\n\nStep one, done.\n\nStep two.\n');
  assert.match(store.editText('p', { oldText: 'Step', newText: 'x' }).error, /2 times/);
  assert.deepEqual(store.editText('p', { body: store.readText('p').body, baseRevision: 3 }), { ok: true, revision: 3, changed: false });
  assert.deepEqual(db.listPlanDocRevisions('p', 10).map(r => r.revision), [3, 2, 1]);
  assert.equal(hasBody('# Only a title\n<!-- note -->\n'), false);
  assert.equal(hasBody('# Title\n\nSome text\n'), true);
  // Comments over several lines, side by side, and one left open, as the old regular expression read them.
  assert.equal(hasBody('# T\n<!-- a\nb -->\n<!-- c --><!-- d -->\n'), false);
  assert.equal(hasBody('# T\n<!-- a --> text <!-- b -->\n'), true);
  assert.equal(hasBody('# T\n<!-- never closed\n'), true);
  assert.equal(hasBody('# T\n<!-->\n'), true);
  assert.equal(hasBody('<!-- <!-- nested --> -->\n'), true);
});

test('only the last 50 versions of the text are kept', () => {
  const { store, db } = setup();
  for (let i = 1; i <= 55; i++) store.editText('p', { body: `v${i}`, baseRevision: i - 1 });
  const kept = db.listPlanDocRevisions('p', 100).map(r => r.revision);
  assert.equal(kept.length, 50);
  assert.equal(kept[0], 55);
  assert.equal(kept[49], 6);
});
