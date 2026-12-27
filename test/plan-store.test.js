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
const { createPlanStore } = require(srcPaths.file('src/main/plan-store'));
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
  db.getProject = (id) => projects.find((p) => p.id === id) || null;
  db.listProjects = () => projects.map((p) => ({ ...p }));
  const changes = [];
  const store = createPlanStore({ db, now: clock(), newId: counter(), onChange: (id) => changes.push(id) });
  return { db, store, projects, links, changes };
}

test('renderTracker and renderTodos are read back by the parser as they were written', () => {
  const phases = [
    {
      id: 'p1',
      text: 'Phase 1: Groundwork',
      done: null,
      items: [
        { id: 'i1', text: 'Read the code', done: true },
        { id: 'i2', text: 'Write it\nup', done: false },
      ],
    },
    { id: 'p2', text: 'Phase 2: Ship', done: true, items: [] },
    { id: 'p3', text: 'Phase 3: Talk', done: false, items: [{ id: 'i3', text: 'Call', done: false }] },
  ];
  const { text, ids } = renderTracker(phases, 'Demo plan tracker');
  const parsed = parsePlan(text);
  assert.deepEqual(
    parsed.phases.map((p) => [p.title, p.headingDone, p.items.map((i) => [i.text, i.done])]),
    [
      [
        'Phase 1: Groundwork',
        null,
        [
          ['Read the code', true],
          ['Write it up', false],
        ],
      ],
      ['Phase 2: Ship', true, []],
      ['Phase 3: Talk', false, [['Call', false]]],
    ],
  );
  for (const phase of parsed.phases) {
    assert.equal(ids[phase.line], phases.find((p) => p.text === phase.title).id);
    for (const item of phase.items) assert.ok(ids[item.line].startsWith('i'));
  }
  const todos = renderTodos(
    [
      { id: 't1', text: 'One', done: false },
      { id: 't2', text: 'Two', done: true },
    ],
    'Demo todos',
  );
  assert.deepEqual(
    parseTodos(todos.text).map((t) => [t.text, t.done, todos.ids[t.line]]),
    [
      ['One', false, 't1'],
      ['Two', true, 't2'],
    ],
  );
  assert.equal(renderTracker([]).text, '');
  assert.equal(renderTodos([]).text, '');
});

test('applyOps adds phases with items, todos, ticks, edits, moves, deletes and restores, and the snapshot has the old shape', () => {
  const { store, links, changes } = setup();
  const added = store.applyOps(
    'p',
    [
      { op: 'add_phase', text: 'Phase 1: Build', ref: 'a' },
      { op: 'add_item', phase: 'a', text: 'Tables' },
      { op: 'add_item', phase: 'a', text: 'Store', done: true },
      { op: 'add_phase', text: 'Phase 2: Ship', ref: 'b' },
      { op: 'add_todo', text: 'Ask about the icon' },
    ],
    'session-1',
  );
  assert.equal(added.ok, true);
  assert.equal(added.created.length, 5);
  assert.deepEqual(changes, ['p']);
  let shot = store.snapshot('p');
  assert.deepEqual(
    shot.plan.phases.map((p) => [p.title, p.headingDone, p.ticked, p.done, p.items.map((i) => i.text)]),
    [
      ['Phase 1: Build', null, 1, false, ['Tables', 'Store']],
      ['Phase 2: Ship', null, 0, false, []],
    ],
  );
  assert.equal(shot.plan.next.title, 'Phase 1: Build');
  assert.deepEqual(
    shot.todos.map((t) => [t.text, t.done]),
    [['Ask about the icon', false]],
  );
  // The line is where the serializer writes the entry, and the parser agrees.
  const tracker = renderTracker(shot.plan.phases.map((p) => ({ id: p.id, text: p.title, done: p.headingDone, items: p.items })));
  const parsed = parsePlan(tracker.text);
  assert.deepEqual(
    parsed.phases.map((p) => p.line),
    shot.plan.phases.map((p) => p.line),
  );
  assert.deepEqual(
    parsed.phases[0].items.map((i) => i.line),
    shot.plan.phases[0].items.map((i) => i.line),
  );
  // The tick of a session is credited to it, with the entry's id.
  assert.deepEqual(
    links.map((l) => [l.file, l.itemText, l.sessionId, l.kind]),
    [['plan', 'Store', 'session-1', 'ticked']],
  );

  const [phase1, phase2] = shot.plan.phases;
  const [tables, storeItem] = phase1.items;
  assert.equal(
    store.applyOps('p', [
      { op: 'set_done', id: tables.id, done: true },
      { op: 'set_text', id: phase2.id, text: '  Phase 2: Release ' },
      { op: 'move', id: storeItem.id, after: null },
      { op: 'move', id: tables.id, phase: phase2.id },
    ]).ok,
    true,
  );
  shot = store.snapshot('p');
  assert.deepEqual(
    shot.plan.phases.map((p) => [p.title, p.items.map((i) => i.text)]),
    [
      ['Phase 1: Build', ['Store']],
      ['Phase 2: Release', ['Tables']],
    ],
  );
  assert.equal(shot.plan.done, 2, 'each phase has all its items ticked');
  assert.equal(links.length, 1, "the user's ticks are not credited to a session");

  assert.equal(store.applyOps('p', [{ op: 'delete', id: phase1.id }]).ok, true);
  assert.deepEqual(
    store.snapshot('p').plan.phases.map((p) => p.title),
    ['Phase 2: Release'],
  );
  assert.equal(store.applyOps('p', [{ op: 'restore', id: phase1.id }]).ok, true);
  shot = store.snapshot('p');
  assert.deepEqual(
    shot.plan.phases.map((p) => [p.title, p.items.map((i) => i.text)]),
    [
      ['Phase 1: Build', ['Store']],
      ['Phase 2: Release', ['Tables']],
    ],
  );
});

test('a batch that fails changes nothing, and says why', () => {
  const { store, changes } = setup();
  store.applyOps('p', [{ op: 'add_todo', text: 'Keep me' }]);
  changes.length = 0;
  const result = store.applyOps('p', [
    { op: 'add_todo', text: 'Gone with the batch' },
    { op: 'set_done', id: 'nope', done: true },
  ]);
  assert.equal(result.ok, false);
  assert.match(result.error, /no nope in this plan/);
  assert.deepEqual(
    store.snapshot('p').todos.map((t) => t.text),
    ['Keep me'],
  );
  assert.deepEqual(changes, []);
  assert.match(store.applyOps('p', [{ op: 'add_todo', text: '   ' }]).error, /blank/);
  assert.match(store.applyOps('p', [{ op: 'explode' }]).error, /Unknown change/);
  assert.match(store.applyOps('p', []).error, /nothing to change/);
});

test('changes made one after the other from stale reads are all kept', () => {
  const { store } = setup();
  store.applyOps('p', [
    { op: 'add_phase', text: 'Phase 1', ref: 'a' },
    { op: 'add_item', phase: 'a', text: 'One' },
    { op: 'add_item', phase: 'a', text: 'Two' },
  ]);
  // Two sessions read the plan, then each changes it: neither loses the other's change.
  const seenByA = store.snapshot('p');
  const seenByB = store.snapshot('p');
  store.applyOps(
    'p',
    [
      { op: 'set_done', id: seenByA.plan.phases[0].items[0].id, done: true },
      { op: 'add_todo', text: 'From A' },
    ],
    'a',
  );
  store.applyOps(
    'p',
    [
      { op: 'set_done', id: seenByB.plan.phases[0].items[1].id, done: true },
      { op: 'add_todo', text: 'From B' },
    ],
    'b',
  );
  const shot = store.snapshot('p');
  assert.deepEqual(
    shot.plan.phases[0].items.map((i) => i.done),
    [true, true],
  );
  assert.deepEqual(
    shot.todos.map((t) => t.text),
    ['From A', 'From B'],
  );
});

test('the text 1.6 kept is only read, and emptied as a new version: the old one stays among the versions', () => {
  const { store, db } = setup();
  assert.deepEqual(store.readText('p'), { body: '', revision: 0 });
  db.savePlanDoc({ projectId: 'p', body: '# Plan\n\nStep one.\n', revision: 1, updatedAt: 't', updatedBy: null });
  assert.deepEqual(store.readText('p'), { body: '# Plan\n\nStep one.\n', revision: 1 });
  assert.equal(store.clearText('p'), 2);
  assert.deepEqual(store.readText('p'), { body: '', revision: 2 });
  assert.deepEqual(
    db.listPlanDocRevisions('p', 10).map((r) => [r.revision, r.body]),
    [
      [2, ''],
      [1, '# Plan\n\nStep one.\n'],
    ],
  );
  // Nothing writes it any more.
  for (const name of ['editText', 'importText']) assert.equal(store[name], undefined, name);
  assert.deepEqual(Object.keys(store.markdown('p', 'P')), ['plan-tracker.md', 'todos.md']);
});

// --- The archive ---

/** The titles of the active phases, and of the archived ones. */
function shelves(store) {
  const { plan } = store.snapshot('p');
  return {
    active: plan.phases.filter((p) => !p.archivedAt).map((p) => p.title),
    archived: plan.phases.filter((p) => p.archivedAt).map((p) => p.title),
  };
}

test('a phase that becomes done goes into the archive, and comes back when it is open again', () => {
  const { store } = setup();
  const { ids } = store.applyOps('p', [
    { op: 'add_phase', text: 'One', ref: 'one' },
    { op: 'add_item', phase: 'one', text: 'a', ref: 'a' },
    { op: 'add_item', phase: 'one', text: 'b', ref: 'b', done: true },
    { op: 'add_phase', text: 'Two', ref: 'two' },
  ]);
  assert.deepEqual(shelves(store), { active: ['One', 'Two'], archived: [] });
  // Its last open item is ticked.
  store.applyOps('p', [{ op: 'set_done', id: ids.a, done: true }]);
  assert.deepEqual(shelves(store), { active: ['Two'], archived: ['One'] });
  const shot = store.snapshot('p');
  assert.deepEqual([shot.plan.done, shot.plan.total, shot.plan.next.title], [1, 2, 'Two'], 'the progress counts the archive');
  assert.deepEqual(shot.archive, { phases: 1, phasesDone: 1, todos: 0, todosDone: 0 });
  // An item is unticked.
  store.applyOps('p', [{ op: 'set_done', id: ids.b, done: false }]);
  assert.deepEqual(shelves(store), { active: ['One', 'Two'], archived: [] });
  // The phase itself is ticked, then unticked.
  store.applyOps('p', [{ op: 'set_done', id: ids.two, done: true }]);
  assert.deepEqual(shelves(store), { active: ['One'], archived: ['Two'] });
  store.applyOps('p', [{ op: 'set_done', id: ids.two, done: false }]);
  assert.deepEqual(shelves(store), { active: ['One', 'Two'], archived: [] });
});

test('an open item that goes into an archived phase brings it back, and takes its tick off', () => {
  const { store } = setup();
  const { ids } = store.applyOps('p', [
    { op: 'add_phase', text: 'One', ref: 'one' },
    { op: 'add_item', phase: 'one', text: 'a', done: true, ref: 'a' },
    { op: 'add_phase', text: 'Two', ref: 'two' },
    { op: 'add_item', phase: 'two', text: 'open', ref: 'open' },
    { op: 'add_item', phase: 'two', text: 'also open' },
  ]);
  store.applyOps('p', [{ op: 'set_done', id: ids.one, done: true }]);
  assert.deepEqual(shelves(store), { active: ['Two'], archived: ['One'] });
  // A ticked item changes nothing; an open one does.
  store.applyOps('p', [{ op: 'add_item', phase: ids.one, text: 'done too', done: true }]);
  assert.deepEqual(shelves(store).archived, ['One']);
  store.applyOps('p', [{ op: 'add_item', phase: ids.one, text: 'one more' }]);
  assert.deepEqual(shelves(store), { active: ['One', 'Two'], archived: [] });
  const one = () => store.snapshot('p').plan.phases.find((p) => p.id === ids.one);
  assert.deepEqual([one().done, one().headingDone], [false, false]);
  // The same for an item moved there, and for one restored there.
  store.applyOps('p', [{ op: 'set_done', id: ids.one, done: true }]);
  store.applyOps('p', [{ op: 'move', id: ids.open, phase: ids.one }]);
  assert.deepEqual(shelves(store).archived, []);
  store.applyOps('p', [
    { op: 'delete', id: ids.open },
    { op: 'set_done', id: ids.one, done: true },
  ]);
  assert.deepEqual(shelves(store).archived, ['One']);
  store.applyOps('p', [{ op: 'restore', id: ids.open }]);
  assert.deepEqual(shelves(store).archived, []);
});

test('a phase is archived by hand, done or not, and taken back; an item and a todo are not', () => {
  const { store } = setup();
  const { ids } = store.applyOps('p', [
    { op: 'add_phase', text: 'Dropped', ref: 'dropped' },
    { op: 'add_item', phase: 'dropped', text: 'a', ref: 'a' },
    { op: 'add_item', phase: 'dropped', text: 'b', ref: 'b' },
    { op: 'add_phase', text: 'Next', ref: 'next' },
    { op: 'add_todo', text: 't', ref: 't' },
  ]);
  assert.equal(store.applyOps('p', [{ op: 'archive', id: ids.dropped }]).changed, true);
  assert.equal(store.applyOps('p', [{ op: 'archive', id: ids.dropped }]).changed, false, 'already there');
  assert.deepEqual(shelves(store), { active: ['Next'], archived: ['Dropped'] });
  const shot = store.snapshot('p');
  assert.equal(shot.plan.next.title, 'Next', 'an archived phase is never the next one');
  assert.deepEqual(shot.archive, { phases: 1, phasesDone: 0, todos: 0, todosDone: 0 });
  // A tick that leaves it unfinished leaves it there.
  store.applyOps('p', [{ op: 'set_done', id: ids.a, done: true }]);
  assert.deepEqual(shelves(store).archived, ['Dropped']);
  store.applyOps('p', [{ op: 'unarchive', id: ids.dropped }]);
  assert.deepEqual(shelves(store), { active: ['Dropped', 'Next'], archived: [] });
  // A done phase taken back by hand stays, also when it is renamed.
  store.applyOps('p', [{ op: 'set_done', id: ids.b, done: true }]);
  store.applyOps('p', [
    { op: 'unarchive', id: ids.dropped },
    { op: 'set_text', id: ids.dropped, text: 'Kept' },
  ]);
  assert.deepEqual(shelves(store).active, ['Kept', 'Next']);
  // In one call the hand wins over the rule.
  store.applyOps('p', [
    { op: 'set_done', id: ids.next, done: true },
    { op: 'unarchive', id: ids.next },
  ]);
  assert.deepEqual(shelves(store).active, ['Kept', 'Next']);
  for (const id of [ids.a, ids.t]) assert.match(store.applyOps('p', [{ op: 'archive', id }]).error, /Only a phase/);
});

test('a ticked todo goes into the archive and an unticked one comes back', () => {
  const { store } = setup();
  const { ids } = store.applyOps('p', [
    { op: 'add_todo', text: 'open', ref: 'a' },
    { op: 'add_todo', text: 'made done', done: true },
  ]);
  const archived = () =>
    store
      .snapshot('p')
      .todos.filter((t) => t.archivedAt)
      .map((t) => t.text);
  assert.deepEqual(archived(), ['made done']);
  store.applyOps('p', [{ op: 'set_done', id: ids.a, done: true }]);
  assert.deepEqual(archived(), ['open', 'made done']);
  assert.deepEqual(store.snapshot('p').archive, { phases: 0, phasesDone: 0, todos: 2, todosDone: 2 });
  store.applyOps('p', [{ op: 'set_done', id: ids.a, done: false }]);
  assert.deepEqual(archived(), ['made done']);
});

test('an import keeps the tick of a phase that has open items, and the lines count the archive', () => {
  const { store } = setup();
  store.importOps('p', [
    { op: 'add_phase', text: 'Closed by hand', done: true, ref: 'x' },
    { op: 'add_item', phase: 'x', text: 'never made' },
    { op: 'add_phase', text: 'Open', ref: 'y' },
    { op: 'add_item', phase: 'y', text: 'to do', ref: 'i' },
  ]);
  const shot = store.snapshot('p');
  assert.deepEqual(shelves(store), { active: ['Open'], archived: ['Closed by hand'] });
  assert.equal(shot.plan.phases[0].headingDone, true);
  // A phone names an item by its line in the whole tracker: the archive does not move it.
  const item = shot.plan.phases[1].items[0];
  assert.equal(parsePlan(store.markdown('p', 'P')['plan-tracker.md']).phases.length, 2, 'the export has the archive too');
  assert.equal(store.entryAtLine('p', 'plan', item.line), item.id);
});

test('a plan with no lists, ids or text is still written, each line without an id', () => {
  assert.deepEqual(renderTracker(null), { text: '', ids: [] });
  assert.deepEqual(renderTodos(undefined), { text: '', ids: [] });
  assert.equal(renderTracker(null, 'Demo tracker').text, '# Demo tracker\n\n');
  assert.deepEqual(
    renderTracker([
      { text: null, done: null },
      { text: 'Two', done: false, items: [{ text: undefined, done: true }] },
    ]),
    {
      text: '## \n\n## [ ] Two\n- [x] \n',
      ids: [null, null, null, null],
    },
  );
  assert.deepEqual(renderTodos([{ text: 'No id', done: false }]), { text: '- [ ] No id\n', ids: [null] });
});
