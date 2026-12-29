// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graphs of codebase-memory-mcp in the Task Manager, on the desktop and
// on the phone: grouped by what can be done with them (the ones whose folder is
// gone and the ones in no project, to review, then each project's), their slice
// of the disk ring, and what a delete asks and answers.

import { COLORS } from './usage-chart';
import type { Slice } from './usage-chart';

/** Whose a code graph is (src/main/graph-usage.ts): a project's, of a folder in no project, or of a folder that is gone. */
export type GraphState = 'project' | 'loose' | 'gone';

/** One code graph of codebase-memory-mcp, as get-graph-usage gives it. */
export type Graph = {
  name: string;
  path: string;
  bytes: number;
  state: GraphState;
  projectId: string | null;
  projectName: string | null;
  /** The project's folder it is of; null when it is only inside one. */
  folder: string | null;
};

/** The answer of get-graph-usage. `graphs` is null until they were measured once. */
export type GraphUsage = {
  ok: boolean;
  measuring: boolean;
  measuredAt: number | null;
  graphs: Graph[] | null;
  totalBytes: number | null;
  error: { code: string | null; message: string } | null;
};

/** The answer of delete-graphs. */
export type GraphsDeleted = { ok: true; deleted: string[]; freedBytes: number; failed: { name: string; error: string }[]; skipped: string[] } | { ok: false; error: string };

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

const bytesOf = (graphs: readonly Graph[]): number => graphs.reduce((sum, graph) => sum + graph.bytes, 0);

/** "1 graph", "3 graphs". */
const countOf = (count: number): string => `${String(count)} graph${count === 1 ? '' : 's'}`;

/** The name of a graph's folder, of a Windows path too. */
function graphTitle({ path }: Pick<Graph, 'path'>): string {
  return path.split(/[\\/]/).findLast(Boolean) ?? path;
}

/** The folders CBM has more than one graph of. */
function indexedTwice(graphs: readonly Graph[]): Set<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const { path } of graphs) (seen.has(path) ? twice : seen).add(path);
  return twice;
}

function groupGraphs(graphs: readonly Graph[]): GraphGroups {
  const inState = (state: GraphState) => graphs.filter((graph) => graph.state === state);
  const group = (key: string, title: string, note: string, own: Graph[]): GraphGroup[] => own.flatMap((first, i) => (i ? [] : [{ key, title, note, state: first.state, graphs: own, bytes: bytesOf(own) }]));
  const owned = inState('project');
  const projects = [...new Set(owned.map((graph) => graph.projectId))].flatMap((id) => {
    const own = owned.filter((graph) => graph.projectId === id);
    return group(`project:${String(id)}`, String(own[0]?.projectName), [...new Set(own.map(graphTitle))].join(', '), own);
  });
  return {
    review: [...group('gone', 'Folder gone', 'The folder is no longer on this computer, so nothing uses its graph', inState('gone')), ...group('loose', 'Not in a project', 'The folder is there, but no project has it', inState('loose'))],
    // Not toSorted: the phone's engine does not have it.
    projects: [...projects].sort((a, b) => b.bytes - a.bytes),
    bytes: { project: bytesOf(owned), loose: bytesOf(inState('loose')), gone: bytesOf(inState('gone')) },
  };
}

/**
 * The disk ring's slices (diskSlices) with the code graphs first, in the app's
 * colour. CBM keeps them outside the projects' folders, so they come out of the
 * other files, or of all that is used while the projects are being measured.
 */
function withGraphs(slices: Slice[], graphBytes: number | null): Slice[] {
  if (!graphBytes) return slices;
  let bytes = 0;
  const others = slices.map((slice) => {
    if (slice.key !== 'other-files' && slice.key !== 'used') return slice;
    bytes = Math.min(graphBytes, slice.bytes);
    return { ...slice, label: 'Other files', bytes: slice.bytes - bytes };
  });
  return [{ key: 'graphs', kind: 'used', label: 'Code graphs', bytes, color: COLORS.app }, ...others];
}

// ---- What a delete says ----

/** What a delete means for the folders of the graphs. */
const AFTER: Record<GraphState, { one: string; more: string }> = {
  gone: { one: 'Its folder is no longer on this computer, so nothing uses it.', more: 'Their folders are no longer on this computer, so nothing uses them.' },
  loose: { one: 'It comes back when the folder is indexed again.', more: 'Each one comes back when its folder is indexed again.' },
  project: { one: 'Until the folder is indexed again, agents work without it.', more: 'Until the folders are indexed again, agents work without them.' },
};
const WHAT_GOES = 'The index goes, with any architecture decisions (ADR) saved in it. Your files are not touched.';

/** What to ask before graphs of one state are deleted. `format` writes a size as the app does. */
function deleteQuestion(graphs: readonly Graph[], state: GraphState, format: (bytes: number) => string): { title: string; text: string } {
  const [first, ...others] = graphs.map(graphTitle);
  const what = others.length ? `${String(graphs.length)} code graphs` : `the code graph of “${first}”`;
  return {
    title: `Delete ${what} and free ${format(bytesOf(graphs))}?`,
    text: `${AFTER[state][others.length ? 'more' : 'one']}\n\n${WHAT_GOES}`,
  };
}

/** What a delete could not do, one line per graph; '' when it did everything. */
function notDeleted(answer: GraphsDeleted, asked: number): string {
  if (!answer.ok) return answer.error;
  const lines = [...answer.failed.map(({ name, error }) => `${name}: ${error}`), ...answer.skipped.map((name) => `${name}: it changed in the meantime`)];
  return lines.length ? `${String(lines.length)} of ${String(asked)} code graphs could not be deleted.\n\n${lines.join('\n')}` : '';
}

// ---- What the list says ----

/** Why there are no graphs to show. */
function noGraphsText(usage: GraphUsage | null): string {
  if (usage?.graphs) return 'There are no code graphs on the computer.';
  if (usage?.error?.code === 'cbm-missing') return 'codebase-memory-mcp is not installed on the computer, so there are no code graphs.';
  if (usage?.error) return `Could not read the code graphs: ${usage.error.message}`;
  return 'Measuring the code graphs…';
}

/** The graphs nothing uses any more: their folder is gone. */
const freeable = (graphs: readonly Graph[]): Graph[] => graphs.filter((graph) => graph.state === 'gone');

const STATE_LABELS: readonly { state: GraphState; label: string }[] = [
  { state: 'project', label: 'In your projects' },
  { state: 'loose', label: 'Not in a project' },
  { state: 'gone', label: 'Folder gone' },
];

/** Whose the graphs are, for one bar and its legend: only the states that have graphs. */
function graphSplit(graphs: readonly Graph[]): { state: GraphState; label: string; bytes: number; count: number }[] {
  return STATE_LABELS.flatMap(({ state, label }) => {
    const own = graphs.filter((graph) => graph.state === state);
    return own.length ? [{ state, label, bytes: bytesOf(own), count: own.length }] : [];
  });
}

export { bytesOf, countOf, deleteQuestion, freeable, graphSplit, graphTitle, groupGraphs, indexedTwice, noGraphsText, notDeleted, withGraphs };
