// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the code graphs read in the table.
import type { Column } from '../../ui/kit';
import type { GraphListLine } from './graph-lines';

function nameText(line: GraphListLine): string {
  if (line.kind === 'section') return line.title;
  if (line.kind === 'group') return `${line.open ? '▾' : '▸'} ${line.group.title}`;
  return `    ${line.title}`;
}

function stateText(line: GraphListLine): string {
  if (line.kind === 'section') return '';
  if (line.kind === 'group') return line.busy ? 'deleting…' : '';
  if (line.deleting) return 'deleting…';
  if (line.indexing) return 'indexing…';
  return line.twice ? 'indexed twice' : '';
}

export const GRAPH_COLUMNS: readonly Column<GraphListLine>[] = [
  { title: 'Code graph', text: nameText, tone: (line) => (line.kind === 'section' ? 'accent' : undefined) },
  { title: 'Graphs', width: 10, align: 'right', text: (line) => (line.kind === 'group' ? line.count : '') },
  { title: 'Size', width: 10, align: 'right', text: (line) => (line.kind === 'section' ? '' : line.size) },
  { title: 'State', width: 14, text: stateText, tone: () => 'warning' },
];

/** The folder of a graph, or why a group is there. */
export function graphDetail(line: GraphListLine | undefined): string {
  if (line?.kind === 'group') return line.group.note;
  return line?.kind === 'graph' ? line.graph.path : '';
}
