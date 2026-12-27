// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two sides of a trace and where their nodes are drawn (part of
// knowledge-model.ts). No DOM, no Node.
import { asRecord, asText, riskOf, shortName, symbol, tableRows, textOrNull } from './knowledge-symbols';
import type { KnowledgeSymbol, TraceLayout, TraceLayoutNode, TraceSides, TraceTree, TraceTreeNode } from './knowledge-types';

// --- Trace ---

/** trace_path: { root, callers, callees } with each side sorted by hop. */
function traceSides(result: unknown): TraceSides {
  const r = asRecord(result);
  const byHop = (a: KnowledgeSymbol, b: KnowledgeSymbol) => (a.hop || 0) - (b.hop || 0);
  return {
    root: r.function != null ? asText(r.function) : null,
    callers: tableRows(r.callers).map(symbol).sort(byHop),
    callees: tableRows(r.callees).map(symbol).sort(byHop),
    callersTotal: Number(r.callers_total) || 0,
    calleesTotal: Number(r.callees_total) || 0,
    cursor: textOrNull(r.next_cursor || r.cursor),
  };
}

/**
 * Places a two-sided call tree: callers to the left of the root, callees to
 * the right, one column per step. Each node is { qn, name, risk?,
 * children? } where children are the next step on the same side (set when
 * the user opened that node). Leaves stack from the top; a parent sits in the
 * middle of its children. Edges point the way the calls go.
 */
type WorkNode = { node: TraceLayoutNode; kids: WorkNode[]; row: number };

/** The layout being made: every node placed, the edges between them and how far apart the columns are. */
type Placing = { placed: WorkNode[]; edges: TraceLayout['edges']; colWidth: number };

/** A node of the tree as the layout draws it, in no column and no row yet. */
function layoutNode(source: TraceTreeNode, id: string, side: TraceLayoutNode['side'], depth: number): TraceLayoutNode {
  return { id, qn: source.qn, name: source.name || shortName(source.qn), label: source.label || null, risk: riskOf(source.risk), side, depth, x: 0, y: 0 };
}

/** The column of one side at one step, and the columns under each of its nodes. */
function placeColumn(into: Placing, list: TraceTreeNode[] | undefined, side: 'callers' | 'callees', at: { depth: number; parentId: string; path: string }): WorkNode[] {
  const { depth, parentId, path } = at;
  const column: WorkNode[] = [];
  for (const child of list || []) {
    const id = `${path}/${child.qn}`;
    const node = { ...layoutNode(child, id, side, depth), expandable: child.children == null, x: (side === 'callers' ? -depth : depth) * into.colWidth };
    const work: WorkNode = { node, kids: [], row: 0 };
    into.placed.push(work);
    into.edges.push(side === 'callees' ? { from: parentId, to: id, side } : { from: id, to: parentId, side });
    work.kids = placeColumn(into, child.children, side, { depth: depth + 1, parentId: id, path: id });
    column.push(work);
  }
  return column;
}

/** Gives the nodes their rows from `next` down; returns the first row left free. */
function assignRows(list: WorkNode[], next: number): number {
  let cursor = next;
  for (const work of list) {
    if (work.kids.length) {
      cursor = assignRows(work.kids, cursor);
      const spanned = work.kids.map((kid) => kid.row);
      work.row = (Math.min(...spanned) + Math.max(...spanned)) / 2;
    } else {
      work.row = cursor;
      cursor += 1;
    }
  }
  return cursor;
}

function shiftRows(list: WorkNode[], by: number): void {
  for (const n of list) {
    n.row += by;
    shiftRows(n.kids, by);
  }
}

function traceLayout(root: TraceTree | null, opts: { colWidth?: number; rowHeight?: number } = {}): TraceLayout {
  const colWidth = opts.colWidth || 200;
  const rowHeight = opts.rowHeight || 34;
  const placed: WorkNode[] = [];
  const edges: TraceLayout['edges'] = [];
  if (!root) return { nodes: [], edges, width: 0, height: 0, minX: 0, maxX: 0 };
  const top: WorkNode = { node: layoutNode(root, 'root', 'root', 0), kids: [], row: 0 };
  const into: Placing = { placed, edges, colWidth };
  placed.push(top);
  const left = placeColumn(into, root.callers, 'callers', { depth: 1, parentId: 'root', path: 'c' });
  const right = placeColumn(into, root.callees, 'callees', { depth: 1, parentId: 'root', path: 'e' });

  const leftRows = assignRows(left, 0);
  const rightRows = assignRows(right, 0);
  const rows = Math.max(leftRows, rightRows, 1);
  // Centre the shorter side and the root on the taller one.
  if (leftRows < rows) shiftRows(left, (rows - leftRows) / 2);
  if (rightRows < rows) shiftRows(right, (rows - rightRows) / 2);
  top.row = (rows - 1) / 2;

  let minX = 0;
  let maxX = 0;
  for (const { node, row } of placed) {
    node.y = row * rowHeight;
    minX = Math.min(minX, node.x);
    maxX = Math.max(maxX, node.x);
  }
  return { nodes: placed.map((work) => work.node), edges, width: maxX - minX + colWidth, height: rows * rowHeight, minX, maxX };
}

export { traceSides, traceLayout };
