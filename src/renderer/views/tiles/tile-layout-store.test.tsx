// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The store of the Session tab's layouts (tileLayouts.v1): who belongs to which layout, re-keys, forgetting, the saved shape,
// and what the store does with storage that is unreadable, invalid or off.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tileIds } from './tile-layout-model';
import { TILE_LAYOUTS_KEY, createTileStore } from './tile-layout-store';
import type { TileNode, TileSplitKind, TileStorage } from './tile-layout-model';

const leaf = (id: string): TileNode => ({ session: id });
const split = (kind: TileSplitKind, a: TileNode, b: TileNode, ratio = 0.5): TileNode => ({ split: kind, ratio, a, b });

/** A localStorage stand-in; `fail` makes every read and write throw. */
function memoryStorage(initial: Record<string, string> = {}, fail = false): TileStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => {
      if (fail) throw new Error('storage off');
      return data.get(key) ?? null;
    },
    setItem: (key, value) => {
      if (fail) throw new Error('storage off');
      data.set(key, value);
    },
  };
}
const saved = (layouts: Record<string, unknown>): Record<string, string> => ({ [TILE_LAYOUTS_KEY]: JSON.stringify({ v: 1, layouts }) });
const idsOf = (layout: { tree: TileNode } | null): string[] | null => (layout ? tileIds(layout.tree) : null);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-03-04T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the layouts a session belongs to', () => {
  it('finds the layout of a session in a scope, main unless said', () => {
    const store = createTileStore(memoryStorage());
    store.set('L1', split('row', leaf('A'), leaf('B')), 'main');
    expect(store.layoutOf('A', 'main')?.id).toBe('L1');
    expect(idsOf(store.layoutOf('B'))).toEqual(['A', 'B']);
    expect(store.layoutOf('A', 'window:w1')).toBeNull();
    expect(store.layoutOf(undefined)).toBeNull();
    expect(store.layoutOf('')).toBeNull();
    expect(store.layoutOf('Z')).toBeNull();
    expect(store.layoutOf('A')?.updatedAt).toBe(Date.parse('2026-03-04T10:00:00Z'));
  });

  it('keeps a session in one layout per scope: a layout that takes it takes it out of the others', () => {
    const store = createTileStore(memoryStorage());
    store.set('L1', split('row', leaf('A'), leaf('B')), 'main');
    store.set('L2', split('col', leaf('B'), leaf('C')), 'main');
    expect(store.layoutOf('B', 'main')?.id).toBe('L2');
    expect(store.layoutOf('A', 'main')).toBeNull();
    store.set('W1', split('row', leaf('B'), leaf('D')), 'window:w1');
    expect(store.layoutOf('B', 'main')?.id).toBe('L2');
    expect(store.layoutOf('B', 'window:w1')?.id).toBe('W1');
    store.set('L2', split('col', leaf('B'), leaf('C')), 'main');
    expect(
      store
        .all()
        .map((layout) => layout.id)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual(['L2', 'W1']);
  });

  it('keeps the other layouts that do not share a session, and the ones of another scope', () => {
    const store = createTileStore(memoryStorage());
    store.set('L1', split('row', leaf('A'), leaf('B')), 'main');
    store.set('L2', split('row', leaf('C'), leaf('D')), 'main');
    store.set('L3', split('row', leaf('A'), leaf('E')), 'window:w9');
    expect(
      store
        .all()
        .map((layout) => layout.id)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual(['L1', 'L2', 'L3']);
  });

  it('ignores a set without a layout id or a scope, and drops a layout set with fewer than two sessions', () => {
    const store = createTileStore(memoryStorage());
    store.set('', split('row', leaf('A'), leaf('B')));
    store.set(undefined, split('row', leaf('A'), leaf('B')));
    store.set('L', split('row', leaf('A'), leaf('B')), '');
    expect(store.all()).toEqual([]);
    store.set('L', split('row', leaf('A'), leaf('B')));
    expect(store.all()).toHaveLength(1);
    store.set('L', leaf('A'));
    expect(store.all()).toEqual([]);
    store.set('L', { not: 'a tree' });
    expect(store.all()).toEqual([]);
  });

  it('drops a layout by its id, and nothing for an unknown one', () => {
    const storage = memoryStorage();
    const store = createTileStore(storage);
    store.set('L', split('row', leaf('A'), leaf('B')));
    store.drop('nope');
    expect(store.all()).toHaveLength(1);
    store.drop('L');
    expect(store.all()).toEqual([]);
  });
});

describe('a session that changes id or goes', () => {
  it('a re-key replaces the id in every layout and is saved', () => {
    const storage = memoryStorage();
    const store = createTileStore(storage);
    store.set('L2', split('col', leaf('B'), leaf('C')), 'main');
    store.set('W1', split('row', leaf('B'), leaf('D')), 'window:w1');
    store.rekey('B', 'B2');
    const again = createTileStore(storage);
    expect(again.layoutOf('B2', 'main')?.tree).toEqual(split('col', leaf('B2'), leaf('C')));
    expect(again.layoutOf('B', 'main')).toBeNull();
    expect(idsOf(again.layoutOf('B2', 'window:w1'))).toEqual(['B2', 'D']);
  });

  it('a layout that already holds the new id only loses the old one, and one left with a session goes', () => {
    const store = createTileStore(memoryStorage());
    store.set('L3', split('row', leaf('E'), split('col', leaf('F'), leaf('G'))), 'main');
    store.rekey('F', 'G');
    expect(store.layoutOf('G')?.tree).toEqual(split('row', leaf('E'), leaf('G')));
    store.rekey('E', 'G');
    expect(store.all()).toEqual([]);
  });

  it('a re-key with a missing id, to the same id, or of an unknown session changes nothing', () => {
    const storage = memoryStorage();
    const store = createTileStore(storage);
    store.set('L', split('row', leaf('A'), leaf('B')));
    const before = storage.data.get(TILE_LAYOUTS_KEY);
    store.rekey('', 'X');
    store.rekey('A', '');
    store.rekey(undefined, 'X');
    store.rekey('A', 'A');
    store.rekey('Z', 'Z2');
    expect(storage.data.get(TILE_LAYOUTS_KEY)).toBe(before);
  });

  it('forget takes a session out of every layout, and a layout left with one session goes', () => {
    const store = createTileStore(memoryStorage());
    store.set('L2', split('col', leaf('B'), leaf('C')), 'main');
    store.set('W1', split('row', leaf('B'), split('col', leaf('D'), leaf('E'))), 'window:w1');
    store.forget('C');
    expect(store.layoutOf('B', 'main')).toBeNull();
    store.forget('Z');
    store.forget(7);
    store.forget('D');
    expect(store.all().map((layout) => [layout.id, layout.scope, tileIds(layout.tree)])).toEqual([['W1', 'window:w1', ['B', 'E']]]);
  });

  it('keeps the shape { v, layouts: { id: { tree, scope, updatedAt } } }', () => {
    const storage = memoryStorage();
    createTileStore(storage).set('L4', split('row', leaf('A'), leaf('B')), 'main');
    expect(JSON.parse(storage.data.get(TILE_LAYOUTS_KEY) ?? 'null')).toEqual({
      v: 1,
      layouts: { L4: { tree: split('row', leaf('A'), leaf('B')), scope: 'main', updatedAt: Date.parse('2026-03-04T10:00:00Z') } },
    });
  });
});

describe('unreadable, invalid or unavailable storage', () => {
  const entry = (tree: unknown, extra: Record<string, unknown> = {}) => ({ tree, scope: 'main', updatedAt: 1, ...extra });

  it('reads none for text that is not JSON, nothing saved, or a saved shape that is not a layouts map', () => {
    const raws = ['{nope', 'null', '5', '[]', '{"v":1,"layouts":[]}', '{"v":1,"layouts":4}', '{"v":1}'];
    for (const raw of raws) {
      const store = createTileStore(memoryStorage({ [TILE_LAYOUTS_KEY]: raw }));
      expect(store.all(), raw).toEqual([]);
      expect(store.layoutOf('A'), raw).toBeNull();
    }
    expect(createTileStore(memoryStorage()).all()).toEqual([]);
  });

  it('skips a layout with an invalid tree, fewer than two sessions, or no scope, and keeps a good one beside it', () => {
    const layouts = {
      bad: entry(split('row', leaf('A'), leaf('B'), 0.95)),
      single: entry(leaf('A')),
      noScope: entry(split('row', leaf('E'), leaf('F')), { scope: '' }),
      nothing: null,
      good: entry(split('row', leaf('C'), leaf('D'), 0.6), { updatedAt: 'x' }),
    };
    const store = createTileStore(memoryStorage(saved(layouts)));
    expect(store.all().map((layout) => [layout.id, layout.updatedAt])).toEqual([['good', 0]]);
  });

  it('gives back copies, never the tree it holds', () => {
    const store = createTileStore(memoryStorage());
    store.set('L', split('row', leaf('A'), leaf('B')));
    const first = store.layoutOf('A');
    expect(first?.tree).not.toBe(store.layoutOf('A')?.tree);
  });

  it('keeps nothing and throws nothing when the storage is off', () => {
    const off = createTileStore(memoryStorage({}, true));
    off.set('L', split('row', leaf('A'), leaf('B')), 'main');
    off.rekey('A', 'A2');
    off.forget('B');
    off.drop('L');
    expect(off.layoutOf('A')).toBeNull();
    expect(off.all()).toEqual([]);
  });
});
