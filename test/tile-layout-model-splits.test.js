// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of tile-layout-model.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fn, plain, tileIds, split, leaf, splitTile, WIDE, dockBesideCards, CARDS, constant } = require('./helpers/tile-layout-model-world');
const parseTileDock = (...args) => fn('parseTileDock')(...args);
const rekeyTileTree = (...args) => fn('rekeyTileTree')(...args);
const graftTile = (...args) => fn('graftTile')(...args);

test('a split that targets an unknown or repeated id changes nothing', () => {
  const tree = split('row', leaf('A'), leaf('B'));
  assert.deepEqual(plain(splitTile(tree, 'Z', 'C', { rect: WIDE })), plain(tree));
  assert.deepEqual(plain(splitTile(tree, 'A', 'B', { rect: WIDE })), plain(tree));
  assert.deepEqual(plain(dockBesideCards(tree, 'C', WIDE)), plain(tree));
  assert.deepEqual(plain(dockBesideCards(split('row', leaf('A'), CARDS), 'A', WIDE)), split('row', leaf('A'), CARDS));
});

test('the overview dock reads as a tree with the cards and one session at least', () => {
  const dock = split('row', leaf('A'), split('col', leaf('B'), CARDS));
  assert.deepEqual(plain(parseTileDock(dock)), dock);
  assert.notEqual(parseTileDock(dock), dock);
  // Nothing saved, something else, or a tree the overview cannot draw: no dock.
  const none = [null, undefined, 'row', { side: 'right' }, CARDS, split('row', leaf('A'), leaf('B')), split('row', leaf('A'), CARDS, 0.95)];
  for (const value of none) assert.equal(parseTileDock(value), null, JSON.stringify(value));
  // Sessions that are not open any more leave; a dock left with the cards alone is none.
  assert.deepEqual(plain(parseTileDock(dock, (id) => id === 'B')), split('col', leaf('B'), CARDS));
  assert.equal(
    parseTileDock(dock, () => false),
    null,
  );
  assert.deepEqual(plain(parseTileDock(dock, () => true)), dock);
});

test("a closed window's layout takes the place of its session's pane", () => {
  const away = split('col', leaf('X'), leaf('Y'));
  const home = split('row', leaf('A'), leaf('X'));
  assert.deepEqual(plain(graftTile(home, 'X', away)), split('row', leaf('A'), split('col', leaf('X'), leaf('Y'))));
  // In the overview's dock, beside the cards.
  assert.deepEqual(plain(graftTile(split('row', leaf('X'), CARDS), 'X', away)), split('row', split('col', leaf('X'), leaf('Y')), CARDS));
  // A session of the window's layout already in the tree moves into it: an id is never in a tree twice.
  assert.deepEqual(plain(graftTile(split('row', leaf('Y'), split('col', leaf('A'), leaf('X'))), 'X', away)), split('col', leaf('A'), split('col', leaf('X'), leaf('Y'))));
  // A pane not in the tree, or a layout without it, changes nothing.
  assert.deepEqual(plain(graftTile(home, 'Z', away)), plain(home));
  assert.deepEqual(plain(graftTile(home, 'A', away)), plain(home));
  assert.equal(graftTile(null, 'X', away), null);
  // The trees given are left as they were.
  assert.deepEqual(plain(home), split('row', leaf('A'), leaf('X')));
  assert.deepEqual(plain(away), split('col', leaf('X'), leaf('Y')));
});

test('a re-keyed session keeps its place, or leaves when the new id is there already', () => {
  const tree = split('row', leaf('A'), split('col', leaf('B'), CARDS));
  assert.deepEqual(plain(rekeyTileTree(tree, 'A', 'A2')), split('row', leaf('A2'), split('col', leaf('B'), CARDS)));
  assert.deepEqual(plain(rekeyTileTree(tree, 'A', 'B')), split('col', leaf('B'), CARDS));
  assert.deepEqual(plain(rekeyTileTree(tree, 'Z', 'Z2')), plain(tree));
  assert.equal(rekeyTileTree(null, 'A', 'A2'), null);
});

// ---- The store of the Session tab's layouts (tileLayouts.v1) ----

/** A localStorage stand-in; `fail` makes every read and write throw. */
function memoryStorage(initial = {}, { fail = false } = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => {
      if (fail) throw new Error('storage off');
      return data.has(key) ? data.get(key) : null;
    },
    setItem: (key, value) => {
      if (fail) throw new Error('storage off');
      data.set(key, String(value));
    },
    removeItem: (key) => {
      if (fail) throw new Error('storage off');
      data.delete(key);
    },
  };
}
const createTileStore = (storage) => fn('createTileStore')(storage);
const idsOf = (layout) => layout && plain(tileIds(layout.tree));

test('a session belongs to one layout per scope and follows a re-key', () => {
  assert.equal(constant('TILE_LAYOUTS_KEY'), 'tileLayouts.v1');
  const storage = memoryStorage();
  const store = createTileStore(storage);
  store.set('L1', split('row', leaf('A'), leaf('B')), 'main');
  assert.equal(store.layoutOf('A', 'main').id, 'L1');
  // The scope is 'main' unless said.
  assert.deepEqual(idsOf(store.layoutOf('B')), ['A', 'B']);
  assert.equal(store.layoutOf('A', 'window:w1'), null);
  // No id is in no layout, not even the cards' (whose leaf has no session).
  assert.equal(store.layoutOf(undefined), null);
  assert.equal(store.layoutOf(''), null);

  // A second main layout that takes B takes it out of L1, which is left with
  // one session and goes: a layout holds two sessions at least.
  store.set('L2', split('col', leaf('B'), leaf('C')), 'main');
  assert.equal(store.layoutOf('B', 'main').id, 'L2');
  assert.equal(store.layoutOf('A', 'main'), null);
  // A layout in another scope keeps its own copy of B.
  store.set('W1', split('row', leaf('B'), leaf('D')), 'window:w1');
  assert.equal(store.layoutOf('B', 'main').id, 'L2');
  assert.equal(store.layoutOf('B', 'window:w1').id, 'W1');

  // A re-key (Codex's real id, a fork) replaces the id in every layout, and is saved.
  store.rekey('B', 'B2');
  const again = createTileStore(storage);
  assert.deepEqual(plain(again.layoutOf('B2', 'main').tree), split('col', leaf('B2'), leaf('C')));
  assert.equal(again.layoutOf('B', 'main'), null);
  assert.deepEqual(idsOf(again.layoutOf('B2', 'window:w1')), ['B2', 'D']);
  // A layout that already holds the new id just loses the old one.
  again.set('L3', split('row', leaf('E'), split('col', leaf('F'), leaf('G'))), 'main');
  again.rekey('F', 'G');
  assert.deepEqual(plain(again.layoutOf('G', 'main').tree), split('row', leaf('E'), leaf('G')));

  // forget takes a session out everywhere; a layout left with one session goes.
  again.forget('C');
  assert.equal(again.layoutOf('B2', 'main'), null);
  assert.deepEqual(
    plain(
      again
        .all()
        .map((l) => l.id)
        .sort(),
    ),
    ['L3', 'W1'],
  );
  const w1 = again.all().find((l) => l.id === 'W1');
  assert.equal(w1.scope, 'window:w1');
  assert.equal(typeof w1.updatedAt, 'number');
  // set with less than two sessions drops the layout.
  again.set('L3', leaf('E'), 'main');
  again.drop('W1');
  assert.deepEqual(plain(again.all()), []);

  // The saved shape: { v, layouts: { id: { tree, scope, updatedAt } } }.
  again.set('L4', split('row', leaf('A'), leaf('B')), 'main');
  const saved = JSON.parse(storage.getItem('tileLayouts.v1'));
  assert.equal(saved.v, 1);
  assert.deepEqual(Object.keys(saved.layouts), ['L4']);
  assert.deepEqual(saved.layouts.L4.tree, split('row', leaf('A'), leaf('B')));
  assert.equal(saved.layouts.L4.scope, 'main');
});

test('a watched store says when the sessions of its layouts change, or their order', () => {
  // Not a name of the classic script: it comes from the module.
  const { watchTileStore } = require('../src/renderer/views/tiles/tile-layout-model.ts');
  const said = [];
  const store = watchTileStore(createTileStore(memoryStorage()), () => said.push(plain(store.all().map((l) => tileIds(l.tree)))));
  const tells = (change) => {
    said.length = 0;
    change();
    return plain(said);
  };

  assert.deepEqual(
    tells(() => store.set('L1', split('row', leaf('A'), leaf('B')), 'main')),
    [[['A', 'B']]],
    'a split',
  );
  assert.deepEqual(
    tells(() => store.set('L1', split('row', leaf('B'), leaf('A')), 'main')),
    [[['B', 'A']]],
    'a pane moved',
  );
  assert.deepEqual(
    tells(() => store.set('L1', split('row', leaf('B'), leaf('A'), 0.7), 'main')),
    [],
    'a divider dragged',
  );
  assert.deepEqual(
    tells(() => store.rekey('A', 'A2')),
    [[['B', 'A2']]],
    'a session that changed id',
  );
  assert.deepEqual(
    tells(() => store.rekey('nobody', 'X')),
    [],
  );
  assert.deepEqual(
    tells(() => store.forget('A2')),
    [[]],
    'a session gone for good: one is left, and the layout goes',
  );
  store.set('L2', split('col', leaf('C'), leaf('D')), 'main');
  assert.deepEqual(
    tells(() => store.drop('L2')),
    [[]],
  );
  assert.deepEqual(
    tells(() => store.drop('L2')),
    [],
  );
  // Reading is the store's own.
  store.set('L3', split('row', leaf('E'), leaf('F')), 'main');
  assert.equal(store.layoutOf('F').id, 'L3');
});

test('unreadable, invalid or unavailable saved layouts read as none', () => {
  const bad = (ratio) => JSON.stringify({ v: 1, layouts: { X: { tree: split('row', leaf('A'), leaf('B'), ratio), scope: 'main', updatedAt: 1 } } });
  for (const raw of ['{nope', 'null', '[]', '{"v":1,"layouts":[]}', bad(0.95), JSON.stringify({ v: 1, layouts: { X: { tree: leaf('A'), scope: 'main' } } })]) {
    const store = createTileStore(memoryStorage({ 'tileLayouts.v1': raw }));
    assert.deepEqual(plain(store.all()), [], raw);
    assert.equal(store.layoutOf('A'), null, raw);
  }
  // A good layout next to a bad one is kept.
  const mixed = JSON.stringify({
    v: 1,
    layouts: {
      X: { tree: split('row', leaf('A'), leaf('B'), 0.95), scope: 'main', updatedAt: 1 },
      Y: { tree: split('row', leaf('C'), leaf('D'), 0.6), scope: 'main', updatedAt: 2 },
      Z: { tree: split('row', leaf('E'), leaf('F')), scope: '', updatedAt: 3 },
    },
  });
  assert.deepEqual(
    plain(
      createTileStore(memoryStorage({ 'tileLayouts.v1': mixed }))
        .all()
        .map((l) => l.id),
    ),
    ['Y'],
  );
  // Storage that throws: nothing is kept and nothing throws.
  const off = createTileStore(memoryStorage({}, { fail: true }));
  off.set('L', split('row', leaf('A'), leaf('B')), 'main');
  off.rekey('A', 'A2');
  off.forget('B');
  off.drop('L');
  assert.equal(off.layoutOf('A'), null);
  assert.deepEqual(plain(off.all()), []);
});

// ---- Dropping a session on a pane (the Sessions tab's drag and drop) ----

const placeTile = (...args) => fn('placeTile')(...args);
const tileDropSide = (...args) => fn('tileDropSide')(...args);

test('a session dropped on a side of a pane takes that half', () => {
  assert.deepEqual(plain(placeTile(leaf('A'), 'A', 'B', 'right')), split('row', leaf('A'), leaf('B')));
  assert.deepEqual(plain(placeTile(leaf('A'), 'A', 'B', 'left')), split('row', leaf('B'), leaf('A')));
  assert.deepEqual(plain(placeTile(leaf('A'), 'A', 'B', 'down')), split('col', leaf('A'), leaf('B')));
  assert.deepEqual(plain(placeTile(leaf('A'), 'A', 'B', 'up')), split('col', leaf('B'), leaf('A')));
  // Deep in a tree, only the target's leaf changes.
  const tree = split('row', leaf('A'), split('col', leaf('B'), leaf('C')), 0.3);
  assert.deepEqual(plain(placeTile(tree, 'C', 'D', 'left')), split('row', leaf('A'), split('col', leaf('B'), split('row', leaf('D'), leaf('C'))), 0.3));
});

test('a session already in the tree moves: it leaves its place first', () => {
  const tree = split('row', leaf('A'), split('col', leaf('B'), leaf('C')));
  // C goes left of A: B takes the whole right side.
  assert.deepEqual(plain(placeTile(tree, 'A', 'C', 'left')), split('row', split('row', leaf('C'), leaf('A')), leaf('B')));
  // Swapping two neighbours: B below C.
  assert.deepEqual(plain(placeTile(tree, 'C', 'B', 'down')), split('row', leaf('A'), split('col', leaf('C'), leaf('B'))));
});

test('a drop that cannot place changes nothing', () => {
  const tree = split('row', leaf('A'), leaf('B'));
  assert.deepEqual(plain(placeTile(tree, 'A', 'A', 'left')), plain(tree));
  assert.deepEqual(plain(placeTile(tree, 'Z', 'C', 'left')), plain(tree));
  assert.deepEqual(plain(placeTile(tree, 'A', 'C', 'middle')), plain(tree));
  assert.equal(placeTile(null, 'A', 'B', 'left'), null);
  // The cards leaf is no target.
  assert.deepEqual(plain(placeTile(split('row', leaf('A'), CARDS), 'A', 'B', 'left')), split('row', split('row', leaf('B'), leaf('A')), CARDS));
  const before = plain(tree);
  placeTile(tree, 'B', 'A', 'down');
  assert.deepEqual(plain(tree), before);
});

test('the drop side is the edge nearest to the pointer', () => {
  const rect = { x: 100, y: 50, width: 400, height: 200 };
  assert.equal(tileDropSide(rect, { x: 110, y: 150 }), 'left');
  assert.equal(tileDropSide(rect, { x: 490, y: 150 }), 'right');
  assert.equal(tileDropSide(rect, { x: 300, y: 55 }), 'up');
  assert.equal(tileDropSide(rect, { x: 300, y: 245 }), 'down');
  // Measured against the pane's own proportions: the middle of a wide pane's top half is "up".
  assert.equal(tileDropSide(rect, { x: 300, y: 90 }), 'up');
  assert.equal(tileDropSide(rect, { x: 180, y: 150 }), 'left');
  // Outside the pane, or no pane: nowhere.
  assert.equal(tileDropSide(rect, { x: 90, y: 150 }), null);
  assert.equal(tileDropSide({ x: 0, y: 0, width: 0, height: 10 }, { x: 0, y: 5 }), null);
  assert.equal(tileDropSide(null, { x: 0, y: 0 }), null);
});

test('the rect a drop side covers is that half of the pane', () => {
  const tileDropRect = (...args) => plain(fn('tileDropRect')(...args));
  const rect = { x: 100, y: 50, width: 400, height: 200 };
  assert.deepEqual(tileDropRect(rect, 'left'), { x: 100, y: 50, width: 200, height: 200 });
  assert.deepEqual(tileDropRect(rect, 'right'), { x: 300, y: 50, width: 200, height: 200 });
  assert.deepEqual(tileDropRect(rect, 'up'), { x: 100, y: 50, width: 400, height: 100 });
  assert.deepEqual(tileDropRect(rect, 'down'), { x: 100, y: 150, width: 400, height: 100 });
  assert.equal(fn('tileDropRect')(rect, 'middle'), null);
});
