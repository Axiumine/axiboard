// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The re-keys kept in localStorage and the stale layouts. Part of session-window-scenarios.js, which loads it in order.
const { SCENARIOS, run, runEach } = require('./session-window-scenarios-base');

// ---- Re-keys and layouts ----

SCENARIOS['rekeys-storage'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w, env } = p;
    add('nothing stored: none read', { read: w.readSessionRekeys() });
    for (const [a, b] of [
      [1, 'x'],
      ['a', ''],
      ['', 'b'],
      ['a', 'a'],
      [null, 'x'],
      ['a', undefined],
    ])
      w.rememberSessionRekey(a, b);
    add('bad input and an unchanged id are not kept', { read: w.readSessionRekeys() });
    w.rememberSessionRekey('a', 'b');
    w.rememberSessionRekey('c', 'd');
    w.rememberSessionRekey('a', 'e');
    add('a new change of the same old id replaces its pair and goes last', { read: w.readSessionRekeys() });
    env.localStorage.setItem('sessionRekeys.v1', '{not json');
    add('unreadable JSON reads as none', { read: w.readSessionRekeys() });
    w.rememberSessionRekey('f', 'g');
    add('and is overwritten by the next change', { read: w.readSessionRekeys() });
    env.localStorage.setItem('sessionRekeys.v1', '{"a":1}');
    add('JSON that is not a list reads as none', { read: w.readSessionRekeys() });
    env.localStorage.setItem('sessionRekeys.v1', JSON.stringify([['a', 'b'], ['c'], [1, 2], 'x', ['d', 'e', 'f'], null]));
    add('only the pairs of two or more strings are read', { read: w.readSessionRekeys() });
    env.localStorage.removeItem('sessionRekeys.v1');
    for (let i = 0; i < 25; i++) w.rememberSessionRekey(`old${i}`, `new${i}`);
    add('at most the last 20 are kept', { count: w.readSessionRekeys().length, first: w.readSessionRekeys()[0], last: w.readSessionRekeys().at(-1) });
    const set = env.localStorage.setItem;
    env.localStorage.setItem = () => {
      throw new Error('quota');
    };
    w.rememberSessionRekey('z', 'y');
    env.localStorage.setItem = set;
    add('a storage that refuses is not an error', { count: w.readSessionRekeys().length, last: w.readSessionRekeys().at(-1) });
  });

SCENARIOS['stale-layouts'] = (golden) =>
  runEach(golden, [
    [
      'main window',
      {
        layouts: [
          { id: 'l1', scope: 'window:S1', tree: { session: 'S1' } },
          { id: 'l2', scope: 'main', tree: { session: 'S2' } },
          { id: 'l3', scope: 'window:S7', tree: { session: 'S7' } },
        ],
      },
      async (p, add) => {
        const { w } = p;
        w.dropStaleWindowLayouts((scope) => scope.startsWith('window:'));
        add('the first call drops the layouts whose scope is stale and marks the page', {});
        p.config.layouts.push({ id: 'l4', scope: 'window:S9', tree: { session: 'S9' } });
        w.dropStaleWindowLayouts((scope) => scope.startsWith('window:'));
        add('the second call does nothing', {});
      },
    ],
    [
      'no store',
      { without: ['tileStore'] },
      async (p, add) => {
        p.w.dropStaleWindowLayouts(() => true);
        add('with no tileStore: marked, nothing dropped', {});
      },
    ],
  ]);
