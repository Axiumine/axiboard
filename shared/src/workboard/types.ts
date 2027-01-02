// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// types.ts — what a board of a project's Workboard is made of: the things drawn on it, and the widgets, which are all the
// rest and which the board treats alike. A field that this version does not know is kept as it is.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** Left, top, width and height, in pixels at 100%; for what is turned, before it is. */
type Box = readonly [x: number, y: number, w: number, h: number];
type Point = readonly [x: number, y: number];

type DrawingKind = 'sticky' | 'text' | 'shape' | 'connector' | 'ink' | 'frame' | 'group' | 'image' | 'icon';
type ElementKind = DrawingKind | 'widget';

/** Who made or changed an element: `session` is null for the user. The name is the one it had then. */
interface Author {
  session: string | null;
  name: string;
}

/** The look of a stretch of text. `color` and `hl` are colours of the board, `size` is in pixels. */
interface Marks {
  b?: true;
  i?: true;
  u?: true;
  s?: true;
  code?: true;
  link?: string;
  color?: string;
  hl?: string;
  size?: number;
}
type Run = readonly [text: string, marks?: Marks];
type Align = 'left' | 'center' | 'right' | 'justify';
interface Paragraph {
  /** `task` is an item with a box to tick. */
  kind: 'p' | 'ul' | 'ol' | 'task';
  /** How far in an item of a list is, from 0. */
  level?: number;
  align?: Align;
  done?: true;
  r: readonly Run[];
}
interface Rich {
  p: readonly Paragraph[];
}

interface Line {
  color: string;
  width: number;
  dash?: 'dashed' | 'dotted';
}
type Side = 'n' | 'e' | 's' | 'w';
/** Where a connector ends: on an element, at a side or at a place of its border (0 to 1 across and down), or at a point. */
type End = { el: string; anchor: 'auto' | Side | Point } | { at: Point };
type Cap = 'none' | 'arrow' | 'triangle' | 'circle' | 'diamond' | 'bar';

interface PropsOf {
  sticky: { text: Rich; color: string; size: 'auto' | number };
  text: { text: Rich; font: 'sans' | 'serif' | 'mono'; size: number; color: string; align: Align; /** As wide as its text. */ auto?: true };
  shape: { shape: string; fill: string; line: Line; text?: Rich; size?: number; color?: string; valign?: 'top' | 'middle' | 'bottom' };
  connector: { from: End; to: End; route: 'straight' | 'elbow' | 'curve'; start: Cap; end: Cap; line: Line; label?: { text: string; at: number }; bend?: readonly number[] };
  ink: { strokes: readonly InkStroke[] };
  frame: { title: string; fill: string; order?: number; folded?: true };
  group: Readonly<Record<string, never>>;
  image: { path: string; natural: Point; crop?: readonly [number, number, number, number]; radius?: number; decorative?: true };
  icon: { name: string; color: string; stroke: number };
  widget: WidgetProps;
}
/** `pts` has x, y and the pressure (0 to 1) of each point, one after the other, from the corner of the element. */
interface InkStroke {
  tool: 'pen' | 'pencil' | 'highlighter';
  color: string;
  width: number;
  pts: readonly number[];
}
/** `v` is the version of `data`, which only the widget reads. */
interface WidgetProps {
  widget: string;
  v: number;
  data: Readonly<Record<string, unknown>>;
}

/** What every element has beside what it is. A field with no value is not there. */
interface Place {
  box: Box;
  /** Degrees, clockwise. */
  rot?: number;
  flip?: 'h' | 'v' | 'hv';
  /** Its place from the back to the front (order.ts). */
  z: string;
  /** The group it belongs to. */
  parent?: string;
  /** The frame it is in. */
  frame?: string;
  lock?: true;
  layer?: 'bg';
  hidden?: true;
  name?: string;
  alt?: string;
}
type ElementOf<K extends ElementKind> = Place & { id: string; kind: K; props: PropsOf[K] };
/** An element that is to be made. */
type NewElement = { [K in ElementKind]: ElementOf<K> }[ElementKind];
/**
 * An element of a board. `ver` grows at each change; `placed` and `written` are the versions in which where it is and what
 * it holds changed last, so that moving a note does not clash with writing in it.
 */
type BoardElement = NewElement & { by: Author; ver: number; placed: number; written: number };
type ElementWith<K extends ElementKind> = ElementOf<K> & Pick<BoardElement, 'by' | 'ver' | 'placed' | 'written'>;

type Paper = 'dots' | 'grid' | 'plain';
interface BoardInfo {
  id: string;
  name: string;
  paper: Paper;
  /** Grows at each change of anything on it. */
  rev: number;
  /** How many elements it has. */
  count: number;
}

export type { Align, Author, BoardElement, BoardInfo, Box, Cap, DrawingKind, ElementKind, ElementOf, ElementWith, End, InkStroke, Line, Marks, NewElement, Paper, Paragraph, Place, Point, PropsOf, Rich, Run, Side, WidgetProps };
