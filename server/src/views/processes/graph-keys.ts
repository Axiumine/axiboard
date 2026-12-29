// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the line the cursor is on, in the list of the code graphs.
import type { Graph, GraphState } from '@axiboard/shared/graph-groups';
import type { KeyBinding } from '../../ui/contract';
import type { GraphLine, GraphListLine, GroupLine } from './graph-lines';

export interface GraphActions {
  /** Deletes graphs of one state, after a yes. */
  readonly remove: (graphs: readonly Graph[], state: GraphState) => void;
  readonly reindex: (graph: Graph) => void;
}

/** Only a group to review is deleted all at once. */
function groupKeys({ group, share, busy }: GroupLine, actions: GraphActions): KeyBinding[] {
  if (share !== null || busy) return [];
  return [{ key: 'x', label: 'delete all', run: () => actions.remove(group.graphs, group.state) }];
}

function graphKeysOf({ graph, deleting, indexing }: GraphLine, actions: GraphActions): KeyBinding[] {
  if (deleting || indexing) return [];
  const keys: KeyBinding[] = [{ key: 'x', label: 'delete', run: () => actions.remove([graph], graph.state) }];
  if (graph.folder) keys.push({ key: 'r', label: 're-index', run: () => actions.reindex(graph) });
  return keys;
}

function lineKeys(line: GraphListLine | undefined, actions: GraphActions): KeyBinding[] {
  if (line?.kind === 'group') return groupKeys(line, actions);
  return line?.kind === 'graph' ? graphKeysOf(line, actions) : [];
}

/** `gone` are the graphs nothing uses, to free with one key. */
export function graphKeys(line: GraphListLine | undefined, gone: readonly Graph[], actions: GraphActions): KeyBinding[] {
  const keys = lineKeys(line, actions);
  if (gone.length) keys.push({ key: 'f', label: 'free space', run: () => actions.remove(gone, 'gone') });
  return keys;
}
