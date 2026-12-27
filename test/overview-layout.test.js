// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The grid of the Overview (shared/src/overview/layout.ts): 12 columns, no two widgets one over the other, no hole
// above a widget, and the list of the phone whose order the computer shows too (phone-layout.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { CATALOG, DEFAULT_LAYOUT, WIDGET_IDS } = require('../shared/src/overview/catalog');
const { COLUMNS, MAX_ITEMS, MAX_ROWS, addWidget, byPlace, checkLayout, isWidgetId, knownWidgets, minOf, moveWidget, removeWidget, resizeWidget, settle, stack } = require('../shared/src/overview/layout');
const { moveInOrder, readingOrder } = require('../shared/src/overview/phone-layout');

const START = DEFAULT_LAYOUT.items;
const NEWER = { id: 'of-a-newer-version', x: 2, y: 0, w: 5, h: 4 };

/** The same numbers at every run: a small generator with a seed (mulberry32). */
function randomFrom(seed) {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296) * below);
  };
}

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const shares = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w;

/** What must hold of a grid whatever was done to it. */
function assertSound(items, note) {
  assert.equal(new Set(items.map(({ id }) => id)).size, items.length, `${note}: a widget is there twice`);
  for (const [i, item] of items.entries()) {
    const min = minOf(item.id);
    assert.ok(item.x >= 0 && item.x + item.w <= COLUMNS, `${note}: ${item.id} is out of the columns`);
    assert.ok(item.w >= min.w && item.h >= min.h, `${note}: ${item.id} is under its smallest size`);
    assert.ok(
      items.slice(i + 1).every((other) => !overlaps(item, other)),
      `${note}: ${item.id} is over another`,
    );
    const floor = Math.max(0, ...items.filter((other) => other !== item && shares(item, other) && other.y < item.y).map((other) => other.y + other.h));
    assert.equal(item.y, floor, `${note}: there is a hole over ${item.id}`);
  }
  assert.deepEqual(items, [...items].sort(byPlace), `${note}: not in reading order`);
}

/** One change at random, of any kind, with places and sizes out of the grid too. */
function change(items, random) {
  const { id } = items[random(items.length)] ?? { id: 'kpi' };
  const kinds = [() => moveWidget(items, id, random(16) - 2, random(60) - 5), () => resizeWidget(items, id, random(15) - 1, random(14) - 1), () => removeWidget(items, id), () => addWidget(items, WIDGET_IDS[random(WIDGET_IDS.length)]), () => moveInOrder(items, id, random(items.length + 4) - 2)];
  return kinds[random(kinds.length)]();
}

test('after hundreds of changes at random nothing overlaps, nothing is too small and there is no hole', () => {
  for (const seed of [1, 7, 2026]) {
    const random = randomFrom(seed);
    let items = checkLayout({ version: 1, items: [...START, { ...NEWER, y: 40 }] }).layout.items;
    for (let step = 0; step < 500; step++) {
      const before = JSON.stringify(items);
      const next = change(items, random);
      assert.equal(JSON.stringify(items), before, `seed ${seed}, step ${step}: the grid that was given has changed`);
      assertSound(next, `seed ${seed}, step ${step}`);
      items = next;
    }
  }
});

test('moving, sizing and ordering lose no widget, one of a newer version included', () => {
  const random = randomFrom(42);
  let items = settle([...START, { ...NEWER, y: 40 }]);
  const ids = items.map(({ id }) => id).sort();
  for (let step = 0; step < 300; step++) {
    const { id } = items[random(items.length)];
    items = [moveWidget(items, id, random(12), random(50)), resizeWidget(items, id, random(13), random(9)), moveInOrder(items, id, random(20))][random(3)];
    assert.deepEqual(items.map((item) => item.id).sort(), ids);
  }
});

test('a widget dragged away and back leaves the grid as it was', () => {
  const away = moveWidget(START, 'needs', 8, 6);
  assertSound(away, 'moved');
  assert.equal(away.find(({ id }) => id === 'needs').x, 8);
  assert.deepEqual(moveWidget(away, 'needs', 0, 6), START);
});

test('a widget moved within its columns passes another once it is past its middle, up and down', () => {
  const [a, b] = [
    { id: 'kpi', x: 0, y: 0, w: 6, h: 4 },
    { id: 'prs', x: 0, y: 4, w: 6, h: 4 },
  ];
  const order = (items) => items.map(({ id }) => id).join(' ');
  assert.equal(order(moveWidget([a, b], 'kpi', 0, 2)), 'kpi prs');
  assert.equal(order(moveWidget([a, b], 'kpi', 0, 3)), 'prs kpi');
  assert.equal(order(moveWidget([a, b], 'prs', 0, 2)), 'kpi prs');
  assert.equal(order(moveWidget([a, b], 'prs', 0, 1)), 'prs kpi');
});

test('a widget stays in the grid: moved past an edge it stops there, made wider it moves left', () => {
  const one = [{ id: 'phase', x: 6, y: 0, w: 4, h: 6 }];
  assert.deepEqual(moveWidget(one, 'phase', 30, -4), [{ id: 'phase', x: 8, y: 0, w: 4, h: 6 }]);
  assert.deepEqual(moveWidget(one, 'phase', -3, 9), [{ id: 'phase', x: 0, y: 0, w: 4, h: 6 }]);
  assert.deepEqual(resizeWidget(one, 'phase', 9, 5), [{ id: 'phase', x: 3, y: 0, w: 9, h: 5 }]);
  assert.deepEqual(resizeWidget(one, 'phase', 40, 5), [{ id: 'phase', x: 0, y: 0, w: 12, h: 5 }]);
  assert.deepEqual(resizeWidget(one, 'phase', 1, 1), [{ id: 'phase', x: 6, y: 0, w: 3, h: 3 }]);
});

test('the smallest size is the one of the catalogue, and three by three for a widget it does not have', () => {
  assert.deepEqual(minOf('factory'), { w: 3, h: 2 });
  assert.deepEqual(minOf('kpi'), { w: 3, h: 3 });
  assert.deepEqual(minOf(NEWER.id), { w: 3, h: 3 });
  assert.deepEqual([isWidgetId('kpi'), isWidgetId(NEWER.id), isWidgetId('toString')], [true, false, false]);
  assert.deepEqual(resizeWidget([{ id: 'factory', x: 0, y: 0, w: 4, h: 4 }], 'factory', 4, 1)[0].h, 2);
});

test('a widget is added at its size in the highest free place, once, and only if the catalogue has it', () => {
  const items = [
    { id: 'kpi', x: 0, y: 0, w: 8, h: 3 },
    { id: 'needs', x: 0, y: 3, w: 12, h: 4 },
  ];
  assert.deepEqual(
    addWidget(items, 'plan').find(({ id }) => id === 'plan'),
    { id: 'plan', x: 8, y: 0, ...CATALOG.plan.size },
  );
  assert.deepEqual(addWidget(items, 'tracks').at(-1), { id: 'tracks', x: 0, y: 7, ...CATALOG.tracks.size });
  assert.deepEqual(addWidget([], 'kpi'), [{ id: 'kpi', x: 0, y: 0, ...CATALOG.kpi.size }]);
  assert.deepEqual(addWidget(items, 'kpi'), items);
  assert.deepEqual(addWidget(items, NEWER.id), items);
});

test('all the 76 widgets fit in one Overview', () => {
  const all = WIDGET_IDS.reduce((items, id) => addWidget(items, id), []);
  assertSound(all, 'all of them');
  assert.equal(all.length, 76);
  assert.equal(checkLayout({ version: 1, items: all }).ok, true);
});

test('a change to a widget that is not there changes nothing', () => {
  assert.deepEqual(moveWidget(START, 'graph', 0, 0), START);
  assert.deepEqual(resizeWidget(START, 'graph', 6, 6), START);
  assert.deepEqual(removeWidget(START, 'graph'), START);
  assert.deepEqual(settle(START, 'graph'), START);
  assert.deepEqual(moveInOrder(START, 'graph', 0), START);
});

test('a widget of a newer version keeps its place and is only not drawn', () => {
  const items = settle([NEWER, { id: 'kpi', x: 0, y: 4, w: 8, h: 3 }]);
  assert.deepEqual(
    items.map(({ id, y }) => [id, y]),
    [
      [NEWER.id, 0],
      ['kpi', 4],
    ],
  );
  assert.deepEqual(knownWidgets(items), [{ id: 'kpi', x: 0, y: 0, w: 8, h: 3 }]);
  assert.equal(knownWidgets(START), START);
  assert.deepEqual(checkLayout({ version: 1, items }).layout.items, items);
});

test('a layout from outside is checked: what cannot be drawn is refused with its reason', () => {
  const good = { id: 'kpi', x: 0, y: 0, w: 8, h: 3 };
  const refused = (items) => checkLayout({ version: 1, items });
  const cases = [
    [checkLayout(null), 'the layout is not an object'],
    [checkLayout('[]'), 'the layout is not an object'],
    [checkLayout({ version: 2, items: [] }), 'the layout is of an unknown version'],
    [checkLayout({ version: 1 }), 'the layout has no list of widgets'],
    [refused(Array.from({ length: MAX_ITEMS + 1 }, (_, i) => ({ ...good, id: `w${i}` }))), 'the layout has more than 200 widgets'],
    [refused([null]), 'a widget is not an object'],
    [refused(['kpi']), 'a widget is not an object'],
    [refused([{ ...good, id: '' }]), 'a widget has no id'],
    [refused([{ ...good, id: 7 }]), 'a widget has no id'],
    ...[{ x: -1 }, { y: -1 }, { w: 0 }, { h: 0 }, { x: 1.5 }, { y: '2' }, { w: NaN }, { h: Infinity }].map((bad) => [refused([{ ...good, ...bad }]), 'kpi: its place and size must be whole numbers']),
    [refused([{ ...good, x: 5 }]), 'kpi: it goes past the 12 columns'],
    [refused([{ ...good, y: MAX_ROWS - 2 }]), 'kpi: it goes past the 1000 rows'],
    [refused([good, { ...good, y: 9 }]), 'kpi: it is there twice'],
    // Each fits by itself, but one over the other they end lower than an app can draw.
    [
      refused([
        { ...good, h: 600 },
        { ...good, id: 'needs', h: 600 },
      ]),
      'needs: it goes past the 1000 rows',
    ],
  ];
  for (const [answer, error] of cases) assert.deepEqual(answer, { ok: false, error });
});

test('a layout saved with widgets one over the other is settled, and only what a widget needs is kept', () => {
  const saved = [
    { id: 'kpi', x: 0, y: 5, w: 8, h: 3, colour: 'red' },
    { id: 'needs', x: 0, y: 5, w: 4, h: 8 },
  ];
  assert.deepEqual(checkLayout({ version: 1, items: saved, extra: true }), {
    ok: true,
    layout: {
      version: 1,
      items: [
        { id: 'kpi', x: 0, y: 0, w: 8, h: 3 },
        { id: 'needs', x: 0, y: 3, w: 4, h: 8 },
      ],
    },
  });
  assert.equal(checkLayout({ version: 1, items: Array.from({ length: MAX_ITEMS }, (_, i) => ({ id: `w${i}`, x: 0, y: 0, w: 3, h: 3 })) }).ok, true);
});

test('stacking what is stacked changes nothing', () => {
  assert.deepEqual(stack(START), START);
  assert.deepEqual(stack(stack([...START].reverse())), stack([...START].reverse()));
});

test('put first in the list of the phone, "Needs you" is first on the computer too', () => {
  const items = moveInOrder(START, 'needs', 0);
  assert.deepEqual(items[0], { id: 'needs', x: 0, y: 0, w: 4, h: 8 });
  assertSound(items, 'needs first');
});

test('the order the phone asked for is the order the computer shows, wherever the grid can give it', () => {
  // On a column of whole rows the grid can always give it.
  const rows = ['kpi', 'needs', 'prs', 'todos', 'graph'].map((id, y) => ({ id, x: 0, y: y * 3, w: 12, h: 3 }));
  for (const [from, { id }] of rows.entries()) {
    for (let to = 0; to < rows.length; to++) {
      const wanted = rows.map((item) => item.id).filter((other) => other !== id);
      wanted.splice(to, 0, id);
      assert.deepEqual(
        readingOrder(moveInOrder(rows, id, to)).map((item) => item.id),
        wanted,
        `${id} from ${from} to ${to}`,
      );
    }
  }
  // Past the ends it goes to the end; in its own place nothing moves.
  assert.equal(moveInOrder(rows, 'kpi', 99).at(-1).id, 'kpi');
  assert.equal(moveInOrder(rows, 'graph', -5)[0].id, 'graph');
  assert.deepEqual(moveInOrder(START, 'needs', 4), START);
});

test('in the first composition a widget goes where it was put in the list, or as near as the grid allows', () => {
  for (const { id } of START) {
    for (let to = 0; to < START.length; to++) {
      const items = moveInOrder(START, id, to);
      assertSound(items, `${id} to ${to}`);
      const index = items.findIndex((item) => item.id === id);
      assert.ok(Math.abs(index - to) <= 2, `${id} was put at ${to} and is at ${index}`);
    }
  }
});
