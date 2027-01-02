// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small map in the corner of the session map (shared/src/session-map/mini-map.ts).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { from, question, session, thing } = require('../testing/session-map');

const { miniMap, miniSight, sightAt } = require(srcPaths.file('shared/src/session-map/mini-map'));
const { layoutMap } = require(srcPaths.file('shared/src/session-map/layout'));
const { mapRoots } = require(srcPaths.file('shared/src/session-map/tree'));
const { NO_FILTERS, seenMap } = require(srcPaths.file('shared/src/session-map/filters'));

const MOST = { width: 200, height: 150 };
const laid = (width, height, cards = []) => ({ width, height, cards });

describe('the small map', () => {
  it('has all of the map, as large as its room allows', () => {
    const { width, height, across, down } = miniMap(laid(2000, 1000), MOST);
    assert.deepEqual({ width, height, across, down }, { width: 200, height: 100, across: 0.1, down: 0.1 });
  });

  it('is never too thin to be read: a long strip is widened, and a wide one made taller', () => {
    const tall = miniMap(laid(1000, 30_000), MOST);
    assert.deepEqual([tall.width, tall.height], [56, 150]);
    const wide = miniMap(laid(30_000, 1000), MOST);
    assert.deepEqual([wide.width, wide.height], [200, 56]);
    assert.equal(tall.across, 0.056);
  });

  it('marks each card with its kind, or its state for a session, and the ones the filters leave out', () => {
    const roots = mapRoots({ sessions: [session('lead', 2, { state: 'working' }), session('cart', 3, { ...from('lead'), state: 'attention' })], questions: [question('asks', 'lead')], things: [thing('total', 'cart')] });
    const seen = seenMap(roots, { ...NO_FILTERS, chosen: { ...NO_FILTERS.chosen, state: ['working'] } });
    const { marks } = miniMap(layoutMap(seen.roots), MOST);
    const said = Object.fromEntries(marks.map(({ id, kind, isDimmed }) => [id, `${kind}${isDimmed ? ', dimmed' : ''}`]));
    assert.equal(said.lead, 'working');
    assert.equal(said.cart, 'attention, dimmed');
    assert.equal(said.asks.split(',')[0], 'question');
    assert.equal(said.total.split(',')[0], 'thing');
    assert.ok(marks.every(({ x, y, width, height }) => x >= 0 && y >= 0 && width >= 1.5 && height >= 1.5));
  });
});

describe('what is in sight', () => {
  const mini = miniMap(laid(2000, 1000), MOST);
  const window = { width: 500, height: 400 };

  it('is marked where it is, smaller when the map is enlarged', () => {
    assert.deepEqual(miniSight(mini, { x: -1000, y: -200, zoom: 1 }, window), { x: 100, y: 20, width: 50, height: 40 });
    assert.deepEqual(miniSight(mini, { x: -1000, y: -200, zoom: 2 }, window), { x: 50, y: 10, width: 25, height: 20 });
  });

  it('never goes out of the small map', () => {
    assert.deepEqual(miniSight(mini, { x: 300, y: 300, zoom: 0.1 }, window), { x: 0, y: 0, width: 200, height: 100 });
    assert.deepEqual(miniSight(mini, { x: 900, y: 0, zoom: 1 }, window), { x: 0, y: 0, width: 0, height: 40 });
  });

  it('moves so that the point touched is in the middle', () => {
    const sight = sightAt(mini, { x: 100, y: 50 }, 2, window);
    assert.deepEqual(sight, { zoom: 2, x: -1750, y: -800 });
    const { x, y, width, height } = miniSight(mini, sight, window);
    assert.deepEqual([x + width / 2, y + height / 2], [100, 50]);
  });
});
