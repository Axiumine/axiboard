// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window that draws on the screen shows (src/main/screen/drawings.ts
// opens it, src/renderer/views/screen draws it). It goes in the address of the
// page: such a window has no preload, and so no way back to the app.
//
// Where each thing is drawn is said here, for the page and for whoever checks
// what is under it (src/main/screen/marking.ts): the two never differ.

import type { Area, Point } from '../main/screen/coordinates';
import type { Mark } from '../main/screen/marks';
import { narrowed } from './narrow';
import { isList, isRecord } from './unknown-values';

export interface ShownDrawing {
  /** For whom it was drawn: a session's name, between quotes. */
  by: string;
  /** The keys that take it away; null when another program has them. */
  keys: string | null;
  /** What it is about, in points of the display the window covers: its words stay there. */
  about: Area;
  /**
   * The parts of that where it may be seen: those that are not Axiboard's. Nothing is drawn outside them, whatever the
   * marks are and wherever the sums below put them.
   */
  within: Area[];
  /** In the same points. */
  marks: Mark[];
}

const isDrawing = (value: unknown): value is ShownDrawing => isRecord(value) && typeof value.by === 'string' && isRecord(value.about) && isList(value.within) && isList(value.marks);

export const drawingHash = (drawing: ShownDrawing): string => encodeURIComponent(JSON.stringify(drawing));

/** A drawing out of the page's address, with its # or without. */
export const readDrawing = (hash: string): ShownDrawing => narrowed(JSON.parse(decodeURIComponent(hash.replace(/^#/, ''))), isDrawing, 'a drawing');

// --- Where it all is ---

/** The page writes in lines this tall, with letters never wider than this (annotations.css). */
const WORDS = { height: 30, letter: 15, sides: 20, most: 472 };
const TAG = { height: 30, letter: 13, sides: 26, above: 12 };
const MARGIN = 8;
/** With less than this of a window on a display, nobody could read whose drawing it is. */
const LEAST = { width: 160, height: 60 };
/** The edge and the shadow around a line, and the head of an arrow. */
const EDGE = 6;
const HEAD = 16;

const around = ({ x, y }: Point, { width, height }: Pick<Area, 'width' | 'height'>): Area => ({ x: x - width, y: y - height, width: width * 2, height: height * 2 });
const grown = ({ x, y, width, height }: Area, by: number): Area => ({ x: x - by, y: y - by, width: width + by * 2, height: height + by * 2 });

/** What the shape of a mark covers; null for a label, which is words alone. */
function shapeArea(mark: Mark): Area | null {
  switch (mark.kind) {
    case 'circle':
      return grown(around(mark.at, mark.radius), EDGE);
    case 'box':
      return grown(mark.area, EDGE);
    case 'arrow': {
      const [x, y] = [Math.min(mark.from.x, mark.to.x), Math.min(mark.from.y, mark.to.y)];
      return grown({ x, y, width: Math.abs(mark.from.x - mark.to.x), height: Math.abs(mark.from.y - mark.to.y) }, HEAD);
    }
    case 'pointer':
      return grown(around(mark.at, { width: 11, height: 11 }), EDGE);
    case 'step':
      return grown(around(mark.at, { width: 14, height: 14 }), EDGE);
    case 'label':
      return null;
  }
}

/** Whether a drawing about this has room for its words, and for the name of whose it is. */
export const hasRoom = ({ width, height }: Area): boolean => width >= LEAST.width && height >= LEAST.height;

/** Where the words of a mark begin: beside its shape, never on it. */
function besideOf(mark: Mark): Point {
  switch (mark.kind) {
    case 'circle':
      return { x: mark.at.x, y: mark.at.y + mark.radius.height + 8 };
    case 'box':
      return { x: mark.area.x, y: mark.area.y + mark.area.height + 8 };
    case 'arrow':
      return { x: mark.from.x, y: mark.from.y + 8 };
    case 'pointer':
      return { x: mark.at.x + 16, y: mark.at.y + 8 };
    case 'step':
      return { x: mark.at.x + 20, y: mark.at.y - 12 };
    case 'label':
      return mark.at;
  }
}

const between = (value: number, least: number, most: number): number => Math.max(least, Math.min(value, most));

/** The room of the words of a mark: they never leave what the drawing is about. */
export function wordsArea(mark: Mark, about: Area): Area {
  const width = Math.min(WORDS.sides + (mark.text ?? '').length * WORDS.letter, WORDS.most, about.width - MARGIN * 2);
  const { x, y } = besideOf(mark);
  return {
    x: between(x, about.x + MARGIN, about.x + about.width - MARGIN - width),
    y: between(y, about.y + MARGIN, about.y + about.height - MARGIN - WORDS.height),
    width,
    height: WORDS.height,
  };
}

/** What each drawing says of itself. */
export const tagOf = ({ by, keys }: Pick<ShownDrawing, 'by' | 'keys'>): string => [`Drawn by Axiboard for ${by}`, ...(keys ? [`${keys} takes it away`] : [])].join(' · ');

/** Its room: at the foot of what the drawing is about. */
export function tagArea(about: Area, tag: string): Area {
  const width = Math.min(TAG.sides + tag.length * TAG.letter, about.width - MARGIN * 2);
  return { x: about.x + (about.width - width) / 2, y: about.y + about.height - TAG.above - TAG.height, width, height: TAG.height };
}

/** All that a drawing covers. */
export function extentsOf(drawing: ShownDrawing): Area[] {
  const { about, marks } = drawing;
  const covered = marks.flatMap((mark) => [shapeArea(mark), mark.text ? wordsArea(mark, about) : null]);
  return [...covered.filter((area) => area !== null), tagArea(about, tagOf(drawing))];
}
