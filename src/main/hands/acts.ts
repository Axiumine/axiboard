// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One thing for the hands to do, read from what whoever thinks asked for. The
// places they give are in the units of the last image, and come out as points
// of the screen: a place outside the image is refused, never moved into it.

import { refuse } from '../session-control-messages';
import type { Point, ShotMap } from '../screen/coordinates';
import { readKeys, readText, type Keys } from './keys';

export const ACTS = ['click', 'double-click', 'right-click', 'drag', 'scroll', 'type', 'keys'] as const;
export type ActName = typeof ACTS[number];

/** As it is asked for. */
export interface UseArgs { act: ActName; x?: number; y?: number; toX?: number; toY?: number; by?: number; text?: string; keys?: string }

/** As it is done. `by`: notches of the wheel, down above zero. */
export type HandAct =
  | { act: 'click'; at: Point; button: 'left' | 'right'; times: 1 | 2 }
  | { act: 'drag'; from: Point; to: Point }
  | { act: 'scroll'; at: Point; by: number }
  | { act: 'type'; text: string }
  | { act: 'keys'; keys: Keys };

export const MOST_NOTCHES = 10;

function placeOf(map: ShotMap, x: number | undefined, y: number | undefined, names: string): Point {
  if (x === undefined || y === undefined) return refuse(`This needs ${names}, in the image.`);
  if (!map.holds({ x, y })) refuse(`${x}, ${y} is outside the image, which is ${map.image.width} by ${map.image.height}.`);
  return map.toScreen({ x, y });
}

function notchesOf(by: number | undefined): number {
  if (by === undefined || !Number.isInteger(by) || by === 0 || Math.abs(by) > MOST_NOTCHES) return refuse(`"by" is how far: from 1 to ${MOST_NOTCHES} down, or below zero up.`);
  return by;
}

export function readAct({ act, x, y, toX, toY, by, text = '', keys = '' }: UseArgs, map: ShotMap): HandAct {
  const at = (): Point => placeOf(map, x, y, '"x" and "y"');
  const readers: Record<ActName, () => HandAct> = {
    click: () => ({ act: 'click', at: at(), button: 'left', times: 1 }),
    'double-click': () => ({ act: 'click', at: at(), button: 'left', times: 2 }),
    'right-click': () => ({ act: 'click', at: at(), button: 'right', times: 1 }),
    drag: () => ({ act: 'drag', from: at(), to: placeOf(map, toX, toY, '"toX" and "toY"') }),
    scroll: () => ({ act: 'scroll', at: at(), by: notchesOf(by) }),
    type: () => ({ act: 'type', text: readText(text) }),
    keys: () => ({ act: 'keys', keys: readKeys(keys) }),
  };
  return Object.hasOwn(readers, act) ? readers[act]() : refuse('No such act.');
}
