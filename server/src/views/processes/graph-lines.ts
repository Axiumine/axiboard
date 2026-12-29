// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graphs as lines of a list: what to review, then each project's, which open on their graphs.
import { bytesOf, countOf, freeable, graphSplit, graphTitle, groupGraphs, indexedTwice, type Graph, type GraphGroup, type GraphUsage } from '@axiboard/shared/graph-groups';
import type { Marks } from './marks';

type Format = (bytes: number) => string;

export interface GraphSummary {
  readonly graphs: readonly Graph[];
  readonly value: string;
  readonly key: string;
  readonly parts: readonly { readonly label: string; readonly count: string; readonly bytes: number; readonly value: string }[];
  /** The graphs nothing uses, which one key frees; empty when there are none, or while they are being deleted. */
  readonly gone: readonly Graph[];
  /** The words of that button, or that there is nothing to free. */
  readonly free: string;
}

export interface SectionLine {
  readonly kind: 'section';
  readonly key: string;
  readonly title: 'To review' | 'Projects';
}

export interface GroupLine {
  readonly kind: 'group';
  readonly key: string;
  readonly group: GraphGroup;
  readonly size: string;
  readonly count: string;
  /** Against the largest project; null for the ones to review, which can be deleted all at once. */
  readonly share: number | null;
  readonly open: boolean;
  readonly busy: boolean;
}

export interface GraphLine {
  readonly kind: 'graph';
  readonly key: string;
  readonly graph: Graph;
  readonly title: string;
  readonly size: string;
  /** codebase-memory-mcp has more than one graph of its folder. */
  readonly twice: boolean;
  readonly indexing: boolean;
  readonly deleting: boolean;
}

export type GraphListLine = SectionLine | GroupLine | GraphLine;

export interface GraphListState {
  readonly marks: Marks;
  /** The groups that are open, by their key. */
  readonly open: ReadonlySet<string>;
}

function freeText(gone: readonly Graph[], freeing: boolean, format: Format): string {
  if (!gone.length) return 'Nothing to clean up';
  return freeing ? 'Deleting…' : `Free ${format(bytesOf(gone))}…`;
}

/** The figures above the list; null when there are no graphs (noGraphsText says why). */
export function graphSummary(usage: GraphUsage | null, marks: Marks, format: Format): GraphSummary | null {
  const graphs = usage?.graphs ?? [];
  if (!graphs.length) return null;
  const gone = freeable(graphs);
  const freeing = gone.some((graph) => marks.deleting.has(graph.name));
  return {
    graphs,
    value: format(bytesOf(graphs)),
    key: `${countOf(graphs.length)} of codebase-memory-mcp, for every agent on the computer`,
    parts: graphSplit(graphs).map(({ label, count, bytes }) => ({ label, bytes, count: countOf(count), value: format(bytes) })),
    gone: freeing ? [] : gone,
    free: freeText(gone, freeing, format),
  };
}

interface Drawn {
  readonly state: GraphListState;
  readonly twice: ReadonlySet<string>;
  readonly format: Format;
}

function graphLine(graph: Graph, { state, twice, format }: Drawn): GraphLine {
  return {
    kind: 'graph',
    key: `graph:${graph.name}`,
    graph,
    title: graphTitle(graph),
    size: format(graph.bytes),
    twice: twice.has(graph.path),
    indexing: state.marks.indexing.has(graph.name),
    deleting: state.marks.deleting.has(graph.name),
  };
}

function groupLines(group: GraphGroup, share: number | null, drawn: Drawn): GraphListLine[] {
  const open = drawn.state.open.has(group.key);
  const busy = group.graphs.some((graph) => drawn.state.marks.deleting.has(graph.name));
  const line: GroupLine = { kind: 'group', key: group.key, group, share, open, busy, size: drawn.format(group.bytes), count: countOf(group.graphs.length) };
  return [line, ...(open ? group.graphs.map((graph) => graphLine(graph, drawn)) : [])];
}

export function graphLines(graphs: readonly Graph[], state: GraphListState, format: Format): GraphListLine[] {
  const { review, projects } = groupGraphs(graphs);
  const drawn = { state, format, twice: indexedTwice(graphs) };
  const most = Math.max(1, ...projects.map((group) => group.bytes));
  const section = (title: SectionLine['title'], lines: GraphListLine[]): GraphListLine[] => (lines.length ? [{ kind: 'section', key: title, title }, ...lines] : []);
  return [
    ...section(
      'To review',
      review.flatMap((group) => groupLines(group, null, drawn)),
    ),
    ...section(
      'Projects',
      projects.flatMap((group) => groupLines(group, group.bytes / most, drawn)),
    ),
  ];
}
