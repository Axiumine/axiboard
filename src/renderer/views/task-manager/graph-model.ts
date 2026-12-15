// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graphs of the Task Manager, grouped by what can be done with them: the
// ones whose folder is gone and the ones in no project, to review, then each
// project's.
import { COLORS } from '../../../../shared/src/usage-chart';
import type { Slice } from '../../../../shared/src/usage-chart';
import type { Graph, GraphState } from './types';

export type GraphGroup = {
  key: string;
  title: string;
  note: string;
  state: GraphState;
  graphs: Graph[];
  bytes: number;
};

export type GraphGroups = {
  review: GraphGroup[];
  projects: GraphGroup[];
  bytes: Record<GraphState, number>;
};

export const bytesOf = (graphs: readonly Graph[]): number => graphs.reduce((sum, graph) => sum + graph.bytes, 0);

/** "1 graph", "3 graphs". */
export const countOf = (count: number): string => `${String(count)} graph${count === 1 ? '' : 's'}`;

/** The name of a graph's folder, of a Windows path too. */
export function graphTitle({ path }: Pick<Graph, 'path'>): string {
  return path.split(/[\\/]/).findLast(Boolean) ?? path;
}

/** The folders CBM has more than one graph of. */
export function indexedTwice(graphs: readonly Graph[]): Set<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const { path } of graphs) (seen.has(path) ? twice : seen).add(path);
  return twice;
}

export function groupGraphs(graphs: readonly Graph[]): GraphGroups {
  const inState = (state: GraphState) => graphs.filter(graph => graph.state === state);
  const group = (key: string, title: string, note: string, own: Graph[]): GraphGroup[] =>
    own.flatMap((first, i) => (i ? [] : [{ key, title, note, state: first.state, graphs: own, bytes: bytesOf(own) }]));
  const owned = inState('project');
  const projects = [...new Set(owned.map(graph => graph.projectId))].flatMap(id => {
    const own = owned.filter(graph => graph.projectId === id);
    return group(`project:${String(id)}`, String(own[0]?.projectName), [...new Set(own.map(graphTitle))].join(', '), own);
  });
  return {
    review: [
      ...group('gone', 'Folder gone', 'The folder is no longer on this computer, so nothing uses its graph', inState('gone')),
      ...group('loose', 'Not in a project', 'The folder is there, but no project has it', inState('loose')),
    ],
    projects: projects.toSorted((a, b) => b.bytes - a.bytes),
    bytes: { project: bytesOf(owned), loose: bytesOf(inState('loose')), gone: bytesOf(inState('gone')) },
  };
}

/**
 * The disk ring's slices (diskSlices) with the code graphs first, in the app's
 * colour. CBM keeps them outside the projects' folders, so they come out of the
 * other files, or of all that is used while the projects are being measured.
 */
export function withGraphs(slices: Slice[], graphBytes: number | null): Slice[] {
  if (!graphBytes) return slices;
  let bytes = 0;
  const others = slices.map((slice) => {
    if (slice.key !== 'other-files' && slice.key !== 'used') return slice;
    bytes = Math.min(graphBytes, slice.bytes);
    return { ...slice, label: 'Other files', bytes: slice.bytes - bytes };
  });
  return [{ key: 'graphs', kind: 'used', label: 'Code graphs', bytes, color: COLORS.app }, ...others];
}
