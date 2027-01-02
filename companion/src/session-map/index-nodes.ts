// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trees of the map looked up by card: its parent, its children, and the rows of the tree view.
import type { SeenNode, SeenRoot } from '@axiboard/shared/session-map/filters';
import { byProject } from '@axiboard/shared/session-map/layout';
import { allOf, type MapRoot } from '@axiboard/shared/session-map/tree';
import type { MapNode, MapSession } from '@axiboard/shared/session-map/types';

export type Found = { node: MapNode; parent: MapNode | null; root: MapRoot };

export function indexNodes(roots: readonly MapRoot[]): ReadonlyMap<string, Found> {
  const found = new Map<string, Found>();
  for (const root of roots) {
    found.set(root.node.id, { node: root.node, parent: null, root });
    for (const node of allOf(root.node)) for (const child of node.children) found.set(child.id, { node: child, parent: node, root });
  }
  return found;
}

export type TreeRow = { kind: 'project'; key: string; project: MapSession['project'] } | { kind: 'origin'; key: string; root: SeenRoot } | { kind: 'node'; key: string; seen: SeenNode; depth: number };

function nodeRows(seen: SeenNode, depth: number): TreeRow[] {
  return [{ kind: 'node', key: seen.node.id, seen, depth }, ...seen.children.flatMap((child) => nodeRows(child, depth + 1))];
}

/** The tree view, flat: each project, each tree under who started it, each card under what it came from. */
export function treeRows(roots: readonly SeenRoot[]): TreeRow[] {
  return byProject(roots).flatMap(({ project, roots: mine }): TreeRow[] => [{ kind: 'project', key: `p:${project.id ?? ''}`, project }, ...mine.flatMap((root): TreeRow[] => [{ kind: 'origin', key: `o:${root.seen.node.id}`, root }, ...nodeRows(root.seen, 0)])]);
}
