// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The saved split layouts (tileLayouts.v1): those of the Session tab, and of a session's own window, kept in the
// storage given. Their trees are read and changed by tile-layout.ts.
import { parseTileTree, pruneTiles, rekeyTileTree, removeTile, tileCopy, tileHasSession, tileIds } from './tile-layout';
import type { StoredLayout, TileLayout, TileNode, TileStorage, TileStore } from './tile-layout-types';

// The Session tab's layouts (and, later, those of a session's own window):
// { v, layouts: { id: { tree, scope, updatedAt } } }, with `scope` 'main' or
// 'window:<id>'. The overview's dock is not kept here.
const TILE_LAYOUTS_KEY = 'tileLayouts.v1';

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';
const isId = (id: unknown): id is string => typeof id === 'string' && id !== '';

// A saved layout when it is a good one: a tree of two sessions at least, and a scope.
function storedLayout(value: unknown): StoredLayout | null {
  if (!isObject(value)) return null;
  const tree = parseTileTree(value.tree);
  const { scope } = value;
  if (!tree || tileIds(tree).length < 2 || !isId(scope)) return null;
  return { tree, scope, updatedAt: Number(value.updatedAt) || 0 };
}

// The saved layouts that are good ones; a storage that throws or holds something unreadable counts as empty.
function readLayouts(storage: TileStorage): Map<string, StoredLayout> {
  const valid = new Map<string, StoredLayout>();
  let saved: unknown;
  try {
    saved = JSON.parse(storage.getItem(TILE_LAYOUTS_KEY) || 'null');
  } catch {
    return valid;
  }
  const layouts = isObject(saved) && saved.layouts;
  if (!isObject(layouts) || Array.isArray(layouts)) return valid;
  for (const [id, value] of Object.entries(layouts)) {
    const layout = storedLayout(value);
    if (layout) valid.set(id, layout);
  }
  return valid;
}

// A layout given a new tree: kept with two sessions or more, dropped below.
function putLayout(layouts: Map<string, StoredLayout>, id: string, tree: unknown, scope: string): void {
  const valid = parseTileTree(tree);
  if (valid && tileIds(valid).length >= 2) layouts.set(id, { tree: valid, scope, updatedAt: Date.now() });
  else layouts.delete(id);
}

// The sessions `ids` leave the layouts of `scope` other than `kept`.
function evictFrom(layouts: Map<string, StoredLayout>, kept: string, ids: ReadonlySet<string>, scope: string): void {
  for (const [id, layout] of [...layouts]) {
    if (id === kept || layout.scope !== scope || !tileIds(layout.tree).some((sid) => ids.has(sid))) continue;
    putLayout(
      layouts,
      id,
      pruneTiles(layout.tree, (sid) => !ids.has(sid)),
      scope,
    );
  }
}

// A layout holds two sessions at least: a set, a re-key or a forget that leaves
// it with fewer drops it. A session is in one layout per scope at most: a set
// takes its sessions out of the scope's other layouts. Every call reads the
// storage again (another window may have written it), and a storage that throws
// or holds something unreadable counts as empty.
function createTileStore(storage: TileStorage): TileStore {
  const read = (): Map<string, StoredLayout> => readLayouts(storage);
  const write = (layouts: Map<string, StoredLayout>): void => {
    try {
      storage.setItem(TILE_LAYOUTS_KEY, JSON.stringify({ v: 1, layouts: Object.fromEntries(layouts) }));
    } catch {
      // A storage that is full or off keeps what it had: the layouts stay on screen, not saved.
    }
  };
  const entry = (id: string, layout: StoredLayout): TileLayout => ({ id, tree: tileCopy(layout.tree), scope: layout.scope, updatedAt: layout.updatedAt });
  // Applies `change(tree)` to every layout that holds `id`, and saves when one changed.
  const each = (id: string, change: (tree: TileNode) => TileNode | null): void => {
    const layouts = read();
    const touched = [...layouts].filter(([, layout]) => tileHasSession(layout.tree, id));
    for (const [layoutId, layout] of touched) putLayout(layouts, layoutId, change(layout.tree), layout.scope);
    if (touched.length) write(layouts);
  };

  return {
    layoutOf(id, scope = 'main') {
      if (!isId(id)) return null;
      const found = [...read()].find(([, layout]) => layout.scope === scope && tileHasSession(layout.tree, id));
      return found ? entry(...found) : null;
    },
    set(layoutId, tree, scope = 'main') {
      if (!isId(layoutId) || !isId(scope)) return;
      const layouts = read();
      const valid = parseTileTree(tree);
      const ids = new Set(valid ? tileIds(valid) : []);
      evictFrom(layouts, layoutId, ids, scope);
      putLayout(layouts, layoutId, valid, scope);
      write(layouts);
    },
    drop(layoutId) {
      const layouts = read();
      if (layouts.delete(layoutId)) write(layouts);
    },
    rekey(oldId, newId) {
      if (!isId(oldId) || !isId(newId) || oldId === newId) return;
      each(oldId, (tree) => rekeyTileTree(tree, oldId, newId));
    },
    forget(id) {
      if (isId(id)) each(id, (tree) => removeTile(tree, id));
    },
    all() {
      return Array.from(read(), ([id, layout]) => entry(id, layout));
    },
  };
}

// `store` that calls `changed` after a write that gave a layout other sessions,
// or another order of them: the sidebar lists the sessions of a layout as one
// group. A ratio is not a change (a divider is dragged many times a second).
function watchTileStore(store: TileStore, changed: () => void): TileStore {
  const listed = (): string => JSON.stringify(store.all().map((l) => [l.id, l.scope, tileIds(l.tree)]));
  const telling = (write: () => void): void => {
    const before = listed();
    write();
    if (listed() !== before) changed();
  };
  return {
    layoutOf: (id, scope) => store.layoutOf(id, scope),
    all: () => store.all(),
    set: (layoutId, tree, scope) => {
      telling(() => {
        store.set(layoutId, tree, scope);
      });
    },
    drop: (layoutId) => {
      telling(() => {
        store.drop(layoutId);
      });
    },
    rekey: (oldId, newId) => {
      telling(() => {
        store.rekey(oldId, newId);
      });
    },
    forget: (id) => {
      telling(() => {
        store.forget(id);
      });
    },
  };
}

export { TILE_LAYOUTS_KEY, createTileStore, watchTileStore };
