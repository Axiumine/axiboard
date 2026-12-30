// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's <svg>: the lanes' edges and the commits' nodes, from the rows and their places in the
// graph. Pure: a lane's color comes from the caller (render.ts), which knows the palette and how to
// escape it. render.ts re-exports what other modules use of it.
import type { GgEdge, GgRow } from './types';

export const GG_ROW_HEIGHT = 28;
export const GG_LANE_WIDTH = 16;
const GG_NODE_RADIUS = 4.5;
// The Uncommitted Changes node and its line: grey, never a lane colour.
export const GG_UNCOMMITTED_COLOR = '#808094';

export interface GgSvgOptions {
  style?: string;
  palette?: readonly string[] | null;
  uncommittedChangesStyle?: string;
  rowHeight?: number;
  laneWidth?: number;
  rowY?: number[] | null;
  height?: number | undefined;
  bendHeight?: number | undefined;
}

/** A row's place in the graph, as far as the drawing reads it. */
export interface GgSvgLane {
  lane: number;
  colorIndex?: number;
  edges?: readonly GgEdge[];
}

export interface GgPoint {
  x: number;
  y: number;
}

interface GgRoute {
  via: number;
  top: number;
  bottom: number;
}

/** The node of one row: its index in the table, where it is drawn and in which color. */
interface GgNodeAt {
  row: number;
  at: GgPoint;
  color: string;
}

/** The measures every row is drawn by. */
interface GgFrame {
  style: 'angular' | 'rounded';
  uncommittedStyle: string;
  rowHeight: number;
  laneWidth: number;
  height: number;
  bendHeight: number;
  count: number;
  byHash: ReadonlyMap<string, number>;
  laneX(lane: number): number;
  yOf(row: number): number;
}

function svgFrame(rows: readonly GgRow[], opts: GgSvgOptions): GgFrame {
  const rowHeight = opts.rowHeight || GG_ROW_HEIGHT;
  const laneWidth = opts.laneWidth || GG_LANE_WIDTH;
  // opts.rowY carries each table row's measured centre, so nodes stay on their
  // rows even when rows differ in height or commit details open inline.
  const rowY = Array.isArray(opts.rowY) && opts.rowY.length === rows.length ? opts.rowY : null;
  return {
    style: opts.style === 'angular' ? 'angular' : 'rounded',
    uncommittedStyle: opts.uncommittedChangesStyle || 'openAtUncommitted',
    rowHeight,
    laneWidth,
    height: rowY && opts.height ? opts.height : rows.length * rowHeight,
    // A table row's own height: measured rows are taller than rowHeight.
    bendHeight: opts.bendHeight || rowHeight,
    count: rows.length,
    byHash: new Map(rows.map((r, i) => [r.hash, i])),
    laneX: (lane) => laneWidth / 2 + lane * laneWidth,
    yOf: (row) => rowY?.at(row) ?? rowHeight / 2 + row * rowHeight,
  };
}

/** One edge from a row's node, down to its parent. */
function rowEdge(frame: GgFrame, { row: i, at: from, color }: GgNodeAt, edge: GgEdge): string {
  // An edge bends into its own lane on the first row, runs straight down,
  // and only bends again on the last row if its parent sits in another lane.
  // A parent that isn't loaded yet keeps the lane running off the bottom.
  // Across an inline Commit Details panel a bend still takes one row's
  // height, as everywhere else, and the line runs straight beside the panel.
  const via = frame.laneX(edge.viaLane ?? edge.toLane);
  const targetRow = frame.byHash.get(edge.parentHash);
  const loaded = targetRow !== undefined;
  const to = { x: loaded ? frame.laneX(edge.toLane) : via, y: loaded ? frame.yOf(targetRow) : frame.height + frame.rowHeight / 2 };
  const span = (loaded ? targetRow : frame.count) - i;
  const top = Math.min(span > 1 ? frame.yOf(i + 1) : to.y, from.y + frame.bendHeight);
  let bottom = frame.height;
  if (loaded) bottom = Math.max(top, span > 1 ? frame.yOf(targetRow - 1) : top, to.y - frame.bendHeight);
  const route = span > 1 || to.y - from.y > frame.bendHeight * 1.5 ? { via, top, bottom } : null;
  return gitGraphEdgePath(from, to, { color, style: frame.style }, route);
}

function rowNode(row: GgRow, at: GgPoint, color: string, uncommittedStyle: string): string {
  if (row.kind === 'uncommitted') {
    const hollow = uncommittedStyle === 'openAtUncommitted';
    return gitGraphNodeCircle(at.x, at.y, color, { hollow, dashed: false, kind: 'uncommitted' });
  }
  if (row.kind === 'stash') return gitGraphNodeCircle(at.x, at.y, color, { hollow: false, diamond: true, kind: 'stash' });
  if (row.isHead) return gitGraphNodeCircle(at.x, at.y, color, { hollow: true, kind: 'head' });
  return gitGraphNodeCircle(at.x, at.y, color, { hollow: false, kind: (row.parents || []).length > 1 ? 'merge' : 'normal' });
}

/** The <svg> of the rows; `colorOf` gives a lane's color by its index, ready for an attribute. */
export function gitGraphSvg(rows: readonly GgRow[], laneAssignments: readonly GgSvgLane[], opts: GgSvgOptions, colorOf: (colorIndex: number) => string): string {
  const frame = svgFrame(rows, opts);
  const maxLane = laneAssignments.reduce((m, a) => Math.max(m, a.lane), 0);
  const width = (maxLane + 1) * frame.laneWidth + frame.laneWidth;
  const paths: string[] = [];
  const nodes: string[] = [];

  for (const [i, row] of rows.entries()) {
    const assignment: GgSvgLane = laneAssignments.at(i) ?? { lane: 0, colorIndex: 0, edges: [] };
    const at = { x: frame.laneX(assignment.lane), y: frame.yOf(i) };
    // Uncommitted Changes are not a commit yet: their node and the line down
    // to the checked-out commit are grey, not a branch colour.
    const color = row.kind === 'uncommitted' ? GG_UNCOMMITTED_COLOR : colorOf(assignment.colorIndex || 0);
    for (const edge of assignment.edges ?? []) paths.push(rowEdge(frame, { row: i, at, color }, edge));
    nodes.push(rowNode(row, at, color, frame.uncommittedStyle));
  }

  return `<svg class="gg-graph-svg" width="${width}" height="${frame.height}" viewBox="0 0 ${width} ${frame.height}" data-gg-lane-width="${frame.laneWidth}" data-gg-row-height="${frame.rowHeight}"><g class="gg-edges">${paths.join('')}</g><g class="gg-nodes">${nodes.join('')}</g></svg>`;
}

/** A bend from `a` to `b`: a straight line, two right angles or a curve. */
function bend(style: string, a: GgPoint, b: GgPoint): string {
  if (a.x === b.x) return ` L${b.x} ${b.y}`;
  const midY = (a.y + b.y) / 2;
  return style === 'angular' ? ` L${a.x} ${midY} L${b.x} ${midY} L${b.x} ${b.y}` : ` C${a.x} ${midY}, ${b.x} ${midY}, ${b.x} ${b.y}`;
}

/** Into the lane `via` by `top`, straight down to `bottom`, then over to the parent. */
function routedPath(from: GgPoint, to: GgPoint, style: string, { via, top, bottom }: GgRoute): string {
  const down = bottom > top ? ` L${via} ${bottom}` : '';
  return `M${from.x} ${from.y}` + bend(style, from, { x: via, y: top }) + down + bend(style, { x: via, y: bottom }, to);
}

function directPath(from: GgPoint, to: GgPoint, style: string): string {
  if (from.x === to.x) return `M${from.x} ${from.y} L${to.x} ${to.y}`;
  if (style === 'angular') {
    const midY = (from.y + to.y) / 2;
    return `M${from.x} ${from.y} L${from.x} ${midY} L${to.x} ${midY} L${to.x} ${to.y}`;
  }
  const controlY = from.y + (to.y - from.y) * 0.5;
  return `M${from.x} ${from.y} C${from.x} ${controlY}, ${to.x} ${controlY}, ${to.x} ${to.y}`;
}

export function gitGraphEdgePath(from: GgPoint, to: GgPoint, look: { color: string; style: string }, route: GgRoute | null): string {
  const d = route ? routedPath(from, to, look.style, route) : directPath(from, to, look.style);
  return `<path d="${d}" fill="none" stroke="${look.color}" stroke-width="1.6" class="gg-edge gg-edge-${look.style}"/>`;
}

export function gitGraphNodeCircle(cx: number, cy: number, color: string, opts: { kind?: string; diamond?: boolean; hollow?: boolean; dashed?: boolean } = {}): string {
  const r = GG_NODE_RADIUS;
  const cls = `gg-node gg-node-${opts.kind || 'normal'}`;
  if (opts.diamond) {
    const pts = `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
    return `<polygon points="${pts}" fill="${color}" class="${cls}"/>`;
  }
  if (opts.hollow) {
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#14141a" stroke="${color}" stroke-width="2" class="${cls}"/>`;
  }
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" class="${cls}"/>`;
}
