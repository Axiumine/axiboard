// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The catalogue of the Overview's widgets, the layouts to start from and the search
// (shared/src/overview/{catalog,catalogue,registry,cells,phone-layout}.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { WIDGET_IDS, CATALOG, DEFAULT_LAYOUT, BEFORE_LAYOUT, EMPTY_LAYOUT } = require('../shared/src/overview/catalog');
const { TAB_NAMES, findWidgets } = require('../shared/src/overview/catalogue');
const { WIDGETS, sourcesOf } = require('../shared/src/overview/registry');
const { SOURCE_KINDS, SOURCE_LABELS } = require('../shared/src/overview/sources');
const { checkLayout } = require('../shared/src/overview/layout');
const { cellsOf } = require('../shared/src/overview/cells');
const { inTwoColumns, shapeFor } = require('../shared/src/overview/phone-layout');

const place = ({ id, x, y, w, h }) => `${id} ${x} ${y} ${w} ${h}`;

test('there are 76 widgets, each with its tab, its name, what it shows and a size that fits the grid', () => {
  assert.equal(WIDGET_IDS.length, 76);
  assert.equal(new Set(WIDGET_IDS).size, 76);
  assert.deepEqual(Object.keys(CATALOG), [...WIDGET_IDS]);
  const tabs = new Set(TAB_NAMES.map(([tab]) => tab));
  for (const id of WIDGET_IDS) {
    const { id: own, tab, title, about, size, min } = CATALOG[id];
    assert.equal(own, id);
    assert.ok(tabs.has(tab), `${id}: ${tab} is not a tab`);
    assert.match(title, /^[A-Z].*[^.]$/, id);
    assert.match(about, /^[A-Z].*[.?]$/, id);
    assert.ok(size.w >= min.w && size.h >= min.h && size.w <= 12, `${id} is made smaller than it may be`);
    assert.deepEqual(min, { w: 3, h: id === 'factory' ? 2 : 3 }, id);
  }
  assert.equal(new Set(WIDGET_IDS.map((id) => CATALOG[id].title)).size, 76, 'two widgets have one name');
});

test('every widget has a definition, with sources that have a kind and a name, and a shape for its skeleton', () => {
  assert.deepEqual(Object.keys(WIDGETS).sort(), [...WIDGET_IDS].sort());
  for (const id of WIDGET_IDS) {
    const { sources, shape, view, title, tab } = WIDGETS[id];
    assert.equal(typeof view, 'function', id);
    assert.deepEqual([title, tab], [CATALOG[id].title, CATALOG[id].tab], id);
    assert.ok(['rows', 'figures', 'bars', 'strip', 'text', 'own'].includes(shape), `${id}: ${shape}`);
    assert.deepEqual(sourcesOf(id), sources);
    for (const name of sources) {
      assert.ok(['now', 'heavy', 'network'].includes(SOURCE_KINDS[name]), `${id}: ${name}`);
      assert.match(SOURCE_LABELS[name], /\S/, `${id}: ${name}`);
    }
  }
  assert.deepEqual(sourcesOf('of-a-newer-version'), []);
});

test('no source is there for nothing: each is read by a widget', () => {
  const used = new Set(WIDGET_IDS.flatMap((id) => [...WIDGETS[id].sources]));
  assert.deepEqual(
    Object.keys(SOURCE_KINDS).filter((name) => !used.has(name)),
    [],
  );
});

test('the composition to start from is the one that was chosen, place by place', () => {
  assert.deepEqual(DEFAULT_LAYOUT.items.map(place), [
    'kpi 0 0 8 3',
    'quota 8 0 4 4',
    'nextstep 0 3 8 3',
    'phase 8 4 4 6',
    'needs 0 6 4 8',
    'waiting 4 6 4 8',
    'todos 8 10 4 6',
    'working 0 14 4 4',
    'stale 4 14 4 4',
    'tasks 8 16 4 5',
    'prs 0 18 4 5',
    'recentfiles 4 18 4 5',
    'schedules 8 21 4 4',
    'board 0 23 8 5',
    'setup 8 25 4 3',
    'fneeds 0 28 4 5',
    'freport 4 28 4 5',
    'reviews 8 28 4 5',
  ]);
});

test('the Overview there was before is offered too, and so is an empty one', () => {
  assert.deepEqual(BEFORE_LAYOUT.items.map(place), ['tracks 0 0 8 10', 'plan 8 0 4 3', 'todos 8 3 4 8', 'factory 8 11 4 2', 'recentfiles 8 13 4 6', 'folders 8 19 4 4', 'kgraph 8 23 4 4', 'added 8 27 4 5']);
  assert.deepEqual(EMPTY_LAYOUT, { version: 1, items: [] });
});

test('the layouts to start from are already as the grid would settle them', () => {
  for (const layout of [DEFAULT_LAYOUT, BEFORE_LAYOUT, EMPTY_LAYOUT]) assert.deepEqual(checkLayout(layout), { ok: true, layout });
});

test('the catalogue is by tab, in the order of the tabs, and holds every widget once', () => {
  const groups = findWidgets('', null);
  assert.deepEqual(
    groups.map(({ name }) => name),
    ['Project', 'Sessions', 'Plan', 'Todos', 'Files', 'Git', 'Mercurial', 'Queue', 'Factory', 'Activity', 'Node Knowledge', 'Preload', 'Settings'],
  );
  assert.deepEqual(
    groups.flatMap(({ entries }) => entries.map(({ id }) => id)),
    [...WIDGET_IDS],
  );
});

test('the search finds every word, in the name, in what a widget shows or in its tab, of one tab or of all', () => {
  const found = (query, tab = null) => findWidgets(query, tab).flatMap(({ entries }) => entries.map(({ id }) => id));
  assert.deepEqual(found('PULL  overlapping'), ['overlap']);
  assert.deepEqual(found('local.sh'), ['preload', 'stale']);
  assert.deepEqual(found('mercurial'), ['hg']);
  assert.deepEqual(found('todos', 'plan'), []);
  assert.deepEqual(found('', 'todos'), ['todos', 'quicktodo', 'todotrend']);
  assert.deepEqual(found('   ', 'todos'), ['todos', 'quicktodo', 'todotrend']);
  assert.deepEqual(findWidgets('zebra', null), []);
});

test('the shape follows the width of the area: the grid from 900, two columns from 600, one under it', () => {
  assert.deepEqual([0, 599, 600, 899, 900, 2400].map(shapeFor), ['one', 'one', 'two', 'two', 'grid', 'grid']);
});

test('in two columns the wide widgets of the first composition take the whole row, and no row has a hole', () => {
  const cells = inTwoColumns(DEFAULT_LAYOUT.items);
  assert.deepEqual(
    cells.map(({ id }) => id),
    DEFAULT_LAYOUT.items.map(({ id }) => id),
  );
  const composed = new Map(DEFAULT_LAYOUT.items.map((item) => [item.id, item]));
  const wide = cells.filter((cell) => cell.wide).map(({ id }) => id);
  for (const id of ['kpi', 'nextstep', 'board']) assert.ok(wide.includes(id), id);
  // The only narrow one of the whole row is left alone between two wide ones: the others are two by two.
  assert.deepEqual(
    wide.filter((id) => composed.get(id).w <= 6),
    ['quota'],
  );
});

test('two narrow widgets of a row are as high as the higher one; six columns are still narrow, seven are not', () => {
  const items = [
    { id: 'a', x: 0, y: 0, w: 6, h: 3 },
    { id: 'b', x: 6, y: 0, w: 6, h: 5 },
    { id: 'c', x: 0, y: 5, w: 7, h: 4 },
    { id: 'd', x: 0, y: 9, w: 4, h: 2 },
  ];
  assert.deepEqual(inTwoColumns(items), [
    { id: 'a', wide: false, h: 5 },
    { id: 'b', wide: false, h: 5 },
    { id: 'c', wide: true, h: 4 },
    { id: 'd', wide: true, h: 2 },
  ]);
  assert.deepEqual(inTwoColumns([]), []);
});

test('the cells follow the reading order in every shape, and only in one column a card grows with its content', () => {
  const items = [
    { id: 'b', x: 4, y: 0, w: 8, h: 3 },
    { id: 'c', x: 0, y: 3, w: 4, h: 5 },
    { id: 'a', x: 0, y: 0, w: 4, h: 3 },
  ];
  assert.deepEqual(cellsOf(items, 'grid'), [
    { id: 'a', h: 3, grows: false, place: { shape: 'grid', x: 0, y: 0, w: 4 } },
    { id: 'b', h: 3, grows: false, place: { shape: 'grid', x: 4, y: 0, w: 8 } },
    { id: 'c', h: 5, grows: false, place: { shape: 'grid', x: 0, y: 3, w: 4 } },
  ]);
  assert.deepEqual(cellsOf(items, 'two'), [
    { id: 'a', h: 3, grows: false, place: { shape: 'two', wide: true } },
    { id: 'b', h: 3, grows: false, place: { shape: 'two', wide: true } },
    { id: 'c', h: 5, grows: false, place: { shape: 'two', wide: true } },
  ]);
  assert.deepEqual(cellsOf(items, 'one'), [
    { id: 'a', h: 3, grows: true, place: { shape: 'one' } },
    { id: 'b', h: 3, grows: true, place: { shape: 'one' } },
    { id: 'c', h: 5, grows: true, place: { shape: 'one' } },
  ]);
});
