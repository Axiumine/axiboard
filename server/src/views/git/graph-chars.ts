// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph drawn with box characters, one line for each commit, from the lanes of the app's own layout
// (shared/src/git-graph-layout.ts). A line leaves a commit sideways into its lane and goes down; it turns into the
// parent's lane on the parent's line.
import type { LayoutRow } from '@axiboard/shared/git-graph-layout';

/** The colour of the Uncommitted Changes and its line: grey, never a lane colour. */
export const GREY = -1;

export interface Cell {
  readonly char: string;
  /** The lane colour, by its index in the palette; GREY. */
  readonly color: number;
}

const UP = 1;
const DOWN = 2;
const LEFT = 4;
const RIGHT = 8;
const VERTICAL = UP | DOWN;

/** The box character of each set of directions. */
const CHARS = [' ', '╵', '╷', '│', '╴', '╯', '╮', '┤', '╶', '╰', '╭', '├', '─', '┴', '┬', '┼'];

export type Marker = 'commit' | 'stash' | 'uncommitted';

const MARKS: Readonly<Record<Marker, string>> = { commit: '●', stash: '◆', uncommitted: '○' };

interface Point {
  bits: number;
  color: number;
}

type Grid = Point[][];

/** A lane takes two columns: its line, and the room before the next one. */
const column = (lane: number): number => lane * 2;

function add(grid: Grid, at: { row: number; column: number }, bits: number, color: number): void {
  const point = grid[at.row]?.[at.column];
  if (!point) return;
  // A line going down keeps its colour where another crosses it.
  if (!(point.bits & VERTICAL) || bits & VERTICAL) point.color = color;
  point.bits |= bits;
}

/** A line across a row, from one lane to another, turning up or down at the far one. */
function across(grid: Grid, line: { row: number; from: number; to: number; turn: number }, color: number): void {
  const { row, from, to, turn } = line;
  const right = to > from;
  add(grid, { row, column: column(from) }, right ? RIGHT : LEFT, color);
  const [low, high] = right ? [from, to] : [to, from];
  for (let at = column(low) + 1; at < column(high); at += 1) add(grid, { row, column: at }, LEFT | RIGHT, color);
  add(grid, { row, column: column(to) }, (right ? LEFT : RIGHT) | turn, color);
}

interface Edge {
  readonly from: number;
  /** The parent's row, or the end of the list when it is not loaded. */
  readonly end: number;
  readonly lane: number;
  readonly via: number;
  readonly to: number;
  readonly color: number;
}

function draw(grid: Grid, edge: Edge): void {
  const { from, end, lane, via, to, color } = edge;
  if (via === lane) add(grid, { row: from, column: column(lane) }, DOWN, color);
  else across(grid, { row: from, from: lane, to: via, turn: DOWN }, color);
  for (let row = from + 1; row < end; row += 1) add(grid, { row, column: column(via) }, VERTICAL, color);
  if (end >= grid.length) return;
  if (via === to) add(grid, { row: end, column: column(via) }, UP, color);
  else across(grid, { row: end, from: to, to: via, turn: UP }, color);
}

function edgesOf(rows: readonly LayoutRow[], markers: ReadonlyMap<string, Marker>): Edge[] {
  const index = new Map(rows.map((row, at) => [row.hash, at]));
  return rows.flatMap((row, from) =>
    row.edges.map((edge): Edge => {
      const found = index.get(edge.parentHash);
      const own = edge.style === 'same-lane' || found === undefined ? row.colorIndex : (rows[found]?.colorIndex ?? row.colorIndex);
      const color = markers.get(row.hash) === 'uncommitted' ? GREY : own;
      return { from, end: found ?? rows.length, lane: row.lane, via: edge.viaLane, to: edge.toLane, color };
    }),
  );
}

const widthOf = (rows: readonly LayoutRow[]): number => column(rows.reduce((most, row) => Math.max(most, row.lane, ...row.edges.flatMap((edge) => [edge.viaLane, edge.toLane])), 0)) + 1;

/** Each row's cells, all as wide as the widest. `markers` says which rows are not plain commits. */
export function graphCells(rows: readonly LayoutRow[], markers: ReadonlyMap<string, Marker> = new Map()): Cell[][] {
  const width = widthOf(rows);
  const grid: Grid = rows.map(() => Array.from({ length: width }, () => ({ bits: 0, color: 0 })));
  for (const edge of edgesOf(rows, markers)) draw(grid, edge);
  return rows.map((row, at) => {
    const marker = markers.get(row.hash) ?? 'commit';
    return (grid[at] as Point[]).map((point, x): Cell => {
      if (x === column(row.lane)) return { char: MARKS[marker], color: marker === 'uncommitted' ? GREY : row.colorIndex };
      return { char: CHARS[point.bits] as string, color: point.color };
    });
  });
}

/** Neighbouring cells of one colour as one piece of text. */
export function runs(cells: readonly Cell[]): { text: string; color: number }[] {
  const out: { text: string; color: number }[] = [];
  for (const cell of cells) {
    const last = out.at(-1);
    if (last && last.color === cell.color) last.text += cell.char;
    else out.push({ text: cell.char, color: cell.color });
  }
  return out;
}
