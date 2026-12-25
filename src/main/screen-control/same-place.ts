// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether an act still goes where it was meant to: the same window, with the
// same thing at the same place, to the letter. A yes of the user to one act
// holds for as long as that is so.

import type { ControlNow } from '../../common/ipc/screen-control-api';
import { present } from '../../common/present';
import type { HandAct } from '../hands/acts';
import { ShotMap, type Point } from '../screen/coordinates';
import { isSameWindow, type Shot } from '../screen/shots';
import { plain } from '../voice/words';
import type { Meant } from './caution';
import { cut } from './next-act';

/** Around the place of an act, in points of the screen: what is there must not have changed since the picture. */
const AROUND = 24;

export const placesOf = (act: HandAct): Point[] => {
  if (act.act === 'drag') return [act.from, act.to];
  return 'at' in act ? [act.at] : [];
};

/** What a picture has around a point of the screen. */
function around({ picture, place }: Shot, at: Point): Buffer {
  const { size } = picture;
  const on = present(place, 'the place of a picture');
  const middle = present(new ShotMap(size, on).toImage(at), 'a place in the picture');
  const half = Math.ceil(AROUND * size.width / on.width);
  const [x, y] = [Math.max(0, middle.x - half), Math.max(0, middle.y - half)];
  const part = { x, y, width: Math.min(size.width - x, 2 * half), height: Math.min(size.height - y, 2 * half) };
  return picture.encode(part, { width: part.width, height: part.height });
}

export const isStill = (before: Shot, now: Shot, act: HandAct): boolean =>
  before.window !== null && now.window !== null && isSameWindow(now.window, before.window) && placesOf(act).every(at => around(before, at).equals(around(now, at)));

const isNear = (a: Point, b: Point | undefined): boolean => b !== undefined && Math.hypot(a.x - b.x, a.y - b.y) < AROUND;

/** An act that the user was asked about, and the picture it was for. */
export interface Asked { meant: Meant; shot: Shot; at: number; isYes: boolean }

/** The question, as the frame shows it. */
export const shownOf = ({ name, act, target, things }: Meant): NonNullable<ControlNow['asks']> => ({
  name, target: cut(target), isCalled: things.map(thing => cut(thing.name)).filter(Boolean).join(' → '), keys: act.act === 'keys' ? [...act.keys.with, act.keys.key].join('+') : '',
});

/** Whether what is about to be done is what the user said yes to: on the same thing, which looks as it did. */
export function isWhatWasAsked({ meant: asked, shot, isYes }: Asked, meant: Meant, now: Shot): boolean {
  const places = placesOf(asked.act);
  const isSame = places.length
    ? placesOf(meant.act).every((at, index) => isNear(at, places[index]))
    : JSON.stringify([asked.act, plain(asked.target)]) === JSON.stringify([meant.act, plain(meant.target)]);
  return isYes && isSame && asked.name === meant.name && JSON.stringify(asked.things) === JSON.stringify(meant.things) && isStill(shot, now, asked.act);
}
