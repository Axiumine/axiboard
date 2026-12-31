// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Composing an Overview, the pure steps (shared/src/overview/{edit,edit-words,edit-drag}.ts): undo and redo, where a
// widget goes with the keys, by hand and in the list of the phone, and what is said of it.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { BEFORE_LAYOUT, CATALOG, DEFAULT_LAYOUT, WIDGET_IDS } = require('../shared/src/overview/catalog');
const Edit = require('../shared/src/overview/edit');
const Words = require('../shared/src/overview/edit-words');
const { movedBy, pickedTo, sizedBy } = require('../shared/src/overview/edit-drag');
const { COLUMNS, MAX_ROWS, minOf } = require('../shared/src/overview/layout');
const { moveInOrder } = require('../shared/src/overview/phone-layout');

const START = DEFAULT_LAYOUT.items;
const common = { layout: DEFAULT_LAYOUT, revision: 3 };
/** What the computer answers for a project without an Overview of its own. */
const SHARED = { layout: DEFAULT_LAYOUT, revision: 0, own: false, common };
/** The same for one with its own. */
const OWN = { layout: BEFORE_LAYOUT, revision: 5, own: true, common };
const info = (text) => ({ text, id: null });
const row = (id, ...[x, y, w, h = 3]) => ({ id, x, y, w, h });
const whereIs = (items, id) => {
  const { x, y } = items.find((item) => item.id === id);
  return [x, y];
};
const orderOf = (items) => items.map(({ id }) => id).join(' ');

test('an edit starts for all the projects, or only for this one when it has its own', () => {
  assert.equal(Edit.startEdit(SHARED).scope, 'all');
  assert.equal(Edit.startEdit(OWN).scope, 'project');
  assert.deepEqual(Edit.startEdit(OWN).items, BEFORE_LAYOUT.items);
  assert.equal(Edit.isChanged(Edit.startEdit(OWN)), false);
});

test('fifty steps can be undone and done again, one by one, and the older ones are forgotten', () => {
  let edit = Edit.startEdit(SHARED);
  const seen = [edit.items];
  for (let i = 1; i <= 55; i++) {
    edit = Edit.step(edit, [row('kpi', 0, 0, 12, 3 + i)], info(`step ${i}`));
    seen.push(edit.items);
  }
  assert.equal(edit.past.length, 50);
  for (let i = 54; i >= 5; i--) {
    edit = Edit.undo(edit);
    assert.deepEqual(edit.items, seen[i]);
  }
  assert.equal(Edit.undo(edit), edit, 'there is nothing left to undo');
  for (let i = 6; i <= 55; i++) {
    edit = Edit.redo(edit);
    assert.deepEqual(edit.items, seen[i]);
  }
  assert.equal(Edit.redo(edit), edit, 'there is nothing left to redo');
});

test('a new step after an undo forgets what could be done again', () => {
  const one = Edit.step(Edit.startEdit(SHARED), [row('kpi', 0, 0, 12)], info('one'));
  const back = Edit.undo(one);
  assert.equal(Edit.isChanged(back), false);
  const other = Edit.step(back, [row('prs', 0, 0, 6)], info('other'));
  assert.equal(Edit.redo(other), other);
  assert.equal(Edit.isChanged(other), true);
});

test('what changes nothing is no step, and neither is what could not be saved', () => {
  const edit = Edit.startEdit(SHARED);
  assert.equal(Edit.step(edit, START, info('nothing')), edit);
  assert.equal(Edit.step(edit, [row('kpi', 0, 0, 12, MAX_ROWS + 1)], info('too low')), edit);
  assert.notEqual(Edit.step(edit, [row('kpi', 0, 0, 12, MAX_ROWS)], info('as low as it goes')), edit);
  for (const other of [{ x: 1 }, { y: 1 }, { w: 7 }, { h: 4 }, { id: 'prs' }]) {
    const items = START.map((item, i) => (i ? item : { ...item, ...other }));
    assert.equal(Edit.isChanged({ ...edit, items }), true, JSON.stringify(other));
  }
});

test('the compositions to start from: the suggested one, the one there was before, an empty one', () => {
  assert.deepEqual(Edit.itemsFrom('default'), START);
  assert.deepEqual(Edit.itemsFrom('before'), BEFORE_LAYOUT.items);
  assert.deepEqual(Edit.itemsFrom('empty'), []);
});

test('nothing is written when what was composed is what is saved, for the projects it is for', () => {
  const edit = Edit.startEdit(SHARED);
  assert.equal(Edit.isAsSaved(edit), true);
  assert.equal(Edit.isAsSaved({ ...edit, scope: 'project' }), false, 'the project would get its own');
  const own = Edit.startEdit(OWN);
  assert.equal(Edit.isAsSaved(own), true);
  assert.equal(Edit.isAsSaved({ ...own, scope: 'all' }), false, 'the common one would change');
  assert.equal(Edit.isAsSaved({ ...own, scope: 'all', items: START }), false, 'the project would follow the common one again');
  assert.equal(Edit.isAsSaved(Edit.startEdit({ ...SHARED, common: { ...common, unreadable: true } })), false);
});

test('a save starts from the layout of its scope, and says when that one could not be read', () => {
  assert.equal(Edit.savedAt(SHARED, 'all'), common);
  assert.equal(Edit.savedAt(SHARED, 'project'), null);
  assert.equal(Edit.savedAt(OWN, 'project'), OWN);
  const ofProject = Edit.startEdit({ ...OWN, unreadable: true });
  assert.equal(Edit.replacesUnreadable(ofProject), true);
  assert.equal(Edit.replacesUnreadable({ ...ofProject, scope: 'all' }), false);
  const ofAll = Edit.startEdit({ ...SHARED, common: { ...common, unreadable: true } });
  assert.equal(Edit.replacesUnreadable(ofAll), true);
  assert.equal(Edit.replacesUnreadable({ ...ofAll, scope: 'project' }), false);
});

test('the Overview found saved meanwhile takes the place of what was composed, and an undo brings that back', () => {
  const mine = Edit.step(Edit.startEdit(SHARED), [row('kpi', 0, 0, 12)], info('mine'));
  const found = { layout: BEFORE_LAYOUT, revision: 0, own: false, common: { layout: BEFORE_LAYOUT, revision: 4 } };
  const loaded = Edit.loadFound(mine, found, info('changed'));
  assert.deepEqual(loaded.items, BEFORE_LAYOUT.items);
  assert.equal(loaded.base, found);
  assert.equal(Edit.isChanged(loaded), false);
  assert.deepEqual(Edit.undo(loaded).items, mine.items);
});

test('from a project with its own Overview, what was found is the one that changed', () => {
  const edit = { ...Edit.startEdit(OWN), scope: 'all' };
  const other = { layout: { version: 1, items: [row('prs', 0, 0, 6)] }, revision: 4 };
  assert.deepEqual(Edit.loadFound(edit, { ...OWN, common: other }, info('')).items, other.layout.items);
  // Its own was changed, and the common one is still that of the start.
  assert.deepEqual(Edit.loadFound(edit, { ...OWN, ...other, revision: 6 }, info('')).items, other.layout.items);
});

test('a widget let go on the grid moves, takes a size or comes from the catalogue', () => {
  assert.deepEqual(whereIs(Edit.dropWidget(START, 'needs', { x: 4, y: 0 }), 'needs'), [4, 0]);
  const sized = Edit.dropWidget(START, 'phase', { w: 9, h: 1 }).find(({ id }) => id === 'phase');
  assert.deepEqual([sized.x, sized.w, sized.h], [8, 4, 3], 'held by its corner it keeps its left side');
  assert.deepEqual(whereIs(Edit.dropWidget(START, 'graph', { x: 30, y: -2 }), 'graph'), [COLUMNS - CATALOG.graph.size.w, 0]);
  assert.deepEqual(whereIs(Edit.dropWidget([], 'graph', { x: -4, y: 7 }), 'graph'), [0, 0]);
  assert.deepEqual(Edit.dropWidget(START, 'of-a-newer-version', { x: 0, y: 0 }), START);
  assert.deepEqual(Edit.dropWidget(START, 'graph', { w: 4, h: 4 }), START);
});

test('an arrow to a side moves one column, and stops at the edge', () => {
  const one = [row('kpi', 1, 0, 8)];
  assert.deepEqual(whereIs(Edit.nudgeWidget(one, 'kpi', 'left'), 'kpi'), [0, 0]);
  assert.deepEqual(whereIs(Edit.nudgeWidget(one, 'kpi', 'right'), 'kpi'), [2, 0]);
  assert.deepEqual(Edit.nudgeWidget([row('kpi', 0, 0, 8)], 'kpi', 'left'), [row('kpi', 0, 0, 8)]);
  assert.deepEqual(Edit.nudgeWidget([row('kpi', 4, 0, 8)], 'kpi', 'right'), [row('kpi', 4, 0, 8)]);
});

test('an arrow up or down passes the widget there, and one that can go nowhere stays', () => {
  const column = [row('kpi', 0, 0, 6, 3), row('prs', 0, 3, 6, 8), row('todos', 0, 11, 6, 4)];
  assert.equal(orderOf(Edit.nudgeWidget(column, 'prs', 'up')), 'prs kpi todos');
  assert.equal(orderOf(Edit.nudgeWidget(column, 'kpi', 'down')), 'prs kpi todos');
  assert.equal(orderOf(Edit.nudgeWidget(column, 'prs', 'down')), 'kpi todos prs');
  assert.equal(orderOf(Edit.nudgeWidget(column, 'todos', 'up')), 'kpi todos prs');
  assert.equal(Edit.nudgeWidget(column, 'kpi', 'up'), column);
  assert.equal(Edit.nudgeWidget(column, 'todos', 'down'), column);
  assert.equal(Edit.nudgeWidget(column, 'graph', 'down'), column);
});

test('with the arrows every widget of the first composition reaches the top and the bottom of its columns', () => {
  for (const { id } of START) {
    for (const to of ['up', 'down']) {
      let items = START;
      const seen = new Set();
      for (let next = Edit.nudgeWidget(items, id, to); next !== items; next = Edit.nudgeWidget(items, id, to)) {
        const key = JSON.stringify(next);
        assert.ok(!seen.has(key) && seen.size < 60, `${id} goes round and round ${to}`);
        seen.add(key);
        items = next;
      }
      const { x, y, w } = items.find((item) => item.id === id);
      const beyond = items.filter((item) => item.id !== id && item.x < x + w && x < item.x + item.w && (to === 'up' ? item.y < y : item.y > y));
      assert.deepEqual(beyond, [], `${id} stops before the end ${to}`);
    }
  }
});

test('put in the list of the phone, a widget goes where it was put, or on the next place the grid can hold', () => {
  assert.deepEqual(Edit.orderWidget(START, 'needs', 0), moveInOrder(START, 'needs', 0));
  assert.equal(Edit.orderWidget(START, 'needs', 4), START, 'it is there already');
  assert.equal(Edit.orderWidget(START, 'graph', 0), START, 'it is not in the list');
  for (const [from, { id }] of START.entries()) {
    for (const by of [-1, 1]) {
      const next = Edit.orderWidget(START, id, from + by);
      if (next === START) assert.ok(from + by < 0 || from + by >= START.length || from === (by < 0 ? 0 : START.length - 1), `${id} cannot go ${by}`);
      else assert.ok(Math.sign(next.findIndex((item) => item.id === id) - from) === by || orderOf(next) !== orderOf(START), `${id} went the other way`);
    }
  }
});

test('the list says when there is nowhere to go on that side', () => {
  // The low one always ends second: it cannot be put before the one that fills the top.
  const items = [row('kpi', 0, 0, 12), row('prs', 0, 3, 12)];
  assert.equal(Edit.orderWidget(items, 'prs', 5), items);
  assert.equal(orderOf(Edit.orderWidget(items, 'prs', 0)), 'prs kpi');
});

test('after a widget is removed the focus goes to the next one, or to the one before at the end', () => {
  const items = [row('kpi', 0, 0, 12), row('prs', 0, 3, 12), row('todos', 0, 6, 12)];
  assert.deepEqual(
    ['kpi', 'prs', 'todos', 'graph'].map((id) => Edit.besides(items, id)),
    ['prs', 'todos', 'prs', null],
  );
  assert.equal(Edit.besides([row('kpi', 0, 0, 12)], 'kpi'), null);
});

test('a drag is told in columns and rows, to the nearest one', () => {
  const pitch = { column: 100, row: 40 };
  const item = row('kpi', 2, 5, 6, 4);
  assert.deepEqual(movedBy(item, { left: 149, top: -61 }, pitch), { x: 3, y: 3 });
  assert.deepEqual(sizedBy(item, { left: -160, top: 21 }, pitch), { w: 4, h: 5 });
  assert.deepEqual(pickedTo({ left: 250, top: 130 }, pitch), { x: 1, y: 2 });
});

test('each step is said with where the widget is, counted from one', () => {
  const item = row('needs', 4, 2, 4, 8);
  assert.equal(Words.movedText(item), 'Needs you, column 5, row 3');
  assert.equal(Words.addedText(item), 'Needs you added, column 5, row 3');
  assert.equal(Words.resizedText(item), 'Needs you, 4 columns wide, 8 rows high');
  assert.equal(Words.sizeText({ w: 1, h: 1 }), '1 column wide, 1 row high');
  assert.equal(Words.placeText({ x: 0, y: 0 }), 'column 1, row 1');
  assert.equal(Words.removedText('needs'), 'Needs you removed');
  assert.equal(Words.stayedText(item, 'place'), 'Needs you stays in column 5, row 3');
  assert.equal(Words.stayedText(item, 'size'), 'Needs you stays 4 columns wide, 8 rows high');
  assert.equal(Words.startedText('default', 18), 'The suggested Overview, 18 widgets');
  assert.equal(Words.startedText('before', 1), 'The classic Overview, 1 widget');
  assert.equal(Words.startedText('empty', 0), 'An empty Overview');
  assert.equal(Words.titleOf('of-a-newer-version'), 'of-a-newer-version');
});

test('the choice of the projects says what it does, with and without an Overview of its own', () => {
  assert.deepEqual(Words.SCOPES, { all: 'All projects', project: 'Only this project' });
  assert.equal(Words.scopeHint('project', false, 'Shop'), 'Shop gets its own Overview, and no longer follows the common one.');
  assert.equal(Words.scopeHint('project', true, 'Shop'), 'Shop keeps its own Overview.');
  assert.equal(Words.scopeHint('all', true, 'Shop'), 'The common Overview becomes this one, and Shop follows it again.');
  assert.equal(Words.scopeHint('all', false, 'Shop'), 'Every project without an Overview of its own shows it.');
  assert.equal(Words.editName('all', 'Shop'), 'the Overview of all projects');
  assert.equal(Words.editName('project', 'Shop'), 'the Overview of Shop');
  assert.match(Words.followText('Shop'), /^Shop will show the common Overview\. .*cannot be undone\.$/);
  assert.equal(Words.CHANGED_ELSEWHERE, 'This overview was changed on another device.');
  assert.match(Words.CHANGED_HINT, /Undo brings yours back/);
  assert.match(Words.UNREADABLE.all, /all projects could not be read.*Done replaces it\.$/);
  assert.match(Words.UNREADABLE.project, /this project could not be read.*Done replaces it\.$/);
  assert.deepEqual(Words.START_NAMES, [
    ['default', 'Suggested'],
    ['before', 'Classic'],
    ['empty', 'Empty'],
  ]);
});

test('no widget can be made smaller than it may be, in any way to size it', () => {
  for (const id of WIDGET_IDS) {
    const items = Edit.dropWidget([], id, { x: 0, y: 0 });
    const { w, h } = Edit.dropWidget(items, id, { w: -3, h: -3 })[0];
    assert.deepEqual({ w, h }, minOf(id), id);
  }
});
