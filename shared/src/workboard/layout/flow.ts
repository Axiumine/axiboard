// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// flow.ts — the places of the boxes of a flow, from the top down: each one under those that lead to it, those of a row in
// the order that crosses the fewest lines. A way back (a loop) does not count for the rows. Our own, and small on purpose.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Point } from '../types';

const ACROSS = 48;
const DOWN = 64;

interface FlowNode {
  id: string;
  size: Point;
}
interface FlowEdge {
  from: string;
  to: string;
}
type Next = ReadonlyMap<string, readonly string[]>;

/** The edges that go on: those that close a loop are left out, as a walk from the first nodes finds them. */
function forward(ids: readonly string[], edges: readonly FlowEdge[]): FlowEdge[] {
  const out: FlowEdge[] = [];
  const state = new Map<string, 'open' | 'done'>();
  const visit = (id: string): void => {
    state.set(id, 'open');
    for (const edge of edges.filter((one) => one.from === id)) {
      if (state.get(edge.to) === 'open' || edge.to === id) continue;
      out.push(edge);
      if (!state.has(edge.to)) visit(edge.to);
    }
    state.set(id, 'done');
  };
  const targets = new Set(edges.map(({ to }) => to));
  // The ones nothing leads to first, so that a flow starts where it starts.
  for (const id of [...ids.filter((one) => !targets.has(one)), ...ids]) if (!state.has(id)) visit(id);
  return out;
}

/** How many edges lead to each node. */
function leadingTo(ids: readonly string[], next: Next): Map<string, number> {
  const count = new Map(ids.map((id) => [id, 0]));
  for (const to of [...next.values()].flat()) count.set(to, (count.get(to) ?? 0) + 1);
  return count;
}

/** The row of each node: one past the lowest of those that lead to it. */
function rowsOf(ids: readonly string[], next: Next): Map<string, number> {
  const waiting = leadingTo(ids, next);
  const rows = new Map(ids.map((id) => [id, 0]));
  const ready = ids.filter((id) => waiting.get(id) === 0);
  for (const id of ready) {
    for (const to of next.get(id) ?? []) {
      rows.set(to, Math.max(rows.get(to) ?? 0, (rows.get(id) ?? 0) + 1));
      waiting.set(to, (waiting.get(to) ?? 1) - 1);
      if (waiting.get(to) === 0) ready.push(to);
    }
  }
  return rows;
}

/** The rows, each put in the order of where those above that lead to it are. */
function ordered(nodes: readonly FlowNode[], rows: ReadonlyMap<string, number>, edges: readonly FlowEdge[]): FlowNode[][] {
  const out: FlowNode[][] = [];
  const at = new Map<string, number>();
  const height = Math.max(0, ...rows.values());
  for (let row = 0; row <= height; row++) {
    const weight = (id: string): number => {
      const above = edges.filter((edge) => edge.to === id).map((edge) => at.get(edge.from) ?? 0);
      return above.length > 0 ? above.reduce((sum, one) => sum + one, 0) / above.length : 0;
    };
    const line = nodes.filter(({ id }) => rows.get(id) === row).sort((a, b) => weight(a.id) - weight(b.id));
    for (const [index, { id }] of line.entries()) at.set(id, index - (line.length - 1) / 2);
    out.push(line);
  }
  return out;
}

/** The left top corner of each node, with the whole flow starting at 0, 0. */
function flowLayout(nodes: readonly FlowNode[], edges: readonly FlowEdge[]): Map<string, Point> {
  const ids = nodes.map(({ id }) => id);
  const kept = forward(ids, edges);
  const next = new Map(ids.map((id) => [id, kept.filter(({ from }) => from === id).map(({ to }) => to)]));
  const lines = ordered(nodes, rowsOf(ids, next), kept);
  const widthOf = (line: readonly FlowNode[]): number => line.reduce((sum, { size }) => sum + size[0] + ACROSS, -ACROSS);
  const widest = Math.max(0, ...lines.map(widthOf));
  const places = new Map<string, Point>();
  let y = 0;
  for (const line of lines) {
    const height = Math.max(0, ...line.map(({ size }) => size[1]));
    let x = (widest - widthOf(line)) / 2;
    for (const { id, size } of line) {
      places.set(id, [Math.round(x), Math.round(y + (height - size[1]) / 2)]);
      x += size[0] + ACROSS;
    }
    y += height + DOWN;
  }
  return places;
}

export type { FlowEdge, FlowNode };
export { flowLayout };
