// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// outline.ts — a flow written as an indented list: each line is a node, and one indented under another comes after it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

interface DiagramNode {
  id: string;
  text: string;
  shape?: string;
  color?: string;
}
interface DiagramEdge {
  from: string;
  to: string;
  label?: string;
}
interface Graph {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

const ITEM = /^([ \t]*)(?:[-*+]|\d{1,3}[.)])[ \t]+(\S.*)$/;

/** What was read of a source, or what is wrong with it. */
type Read = { graph: Graph; error?: undefined } | { graph?: undefined; error: string };
interface Open {
  indent: number;
  id: string;
}
/** The graph so far: the items that may still get a child, and the last one with none above it. */
interface Walk {
  graph: Graph;
  above: Open[];
  lastTop: string;
}

/** Puts an item under the one before it that is less indented; one with none comes after the last such. */
function place(walk: Walk, indent: number, text: string): void {
  const { graph, above } = walk;
  const id = `n${graph.nodes.length + 1}`;
  graph.nodes.push({ id, text });
  while (above.length > 0 && (above.at(-1)?.indent ?? 0) >= indent) above.pop();
  const parent = above.at(-1)?.id ?? walk.lastTop;
  if (parent) graph.edges.push({ from: parent, to: id });
  if (above.length === 0) walk.lastTop = id;
  above.push({ indent, id });
}

/** The nodes and edges of an outline. */
function fromOutline(text: string): Read {
  const walk: Walk = { graph: { nodes: [], edges: [] }, above: [], lastTop: '' };
  for (const line of text.split(/\r\n?|\n/).filter((one) => one.trim())) {
    const match = ITEM.exec(line);
    if (!match) return { error: `outline must be a list with one "- item" per line, children indented: this line is not one: "${line.trim().slice(0, 60)}"` };
    place(walk, (match[1] ?? '').replaceAll('\t', '  ').length, (match[2] ?? '').trim());
  }
  return walk.graph.nodes.length > 0 ? { graph: walk.graph } : { error: 'outline is empty' };
}

export type { DiagramEdge, DiagramNode, Graph, Read };
export { fromOutline };
