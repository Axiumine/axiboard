// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the place an act goes to looks as it did: for the picture it was
// proposed for, right around it; for what the user said yes to, all that they
// were shown.

import { present } from '../../common/present';
import type { HandAct } from '../hands/acts';
import { ShotMap, type Area, type Point, type Size } from '../screen/coordinates';
import { isSameWindow, type Shot } from '../screen/shots';

/** Around the place of an act, in points of the screen: what is there must not have changed since the picture. */
const AROUND: Size = { width: 48, height: 48 };
/** What the user sees of it, as wide as the frame is; of a drag, both ends side by side. */
const SHOWN: Size = { width: 320, height: 160 };
const HALF: Size = { width: 156, height: 160 };

export const placesOf = (act: HandAct): Point[] => {
  if (act.act === 'drag') return [act.from, act.to];
  return 'at' in act ? [act.at] : [];
};

/** Whoever thinks never says a place twice to the point; but no two rows are nearer to each other than this, in points of the screen. */
const NEAR: Size = { width: 48, height: 12 };
/** Nor are two buttons, that are beside each other as well. */
export const NEAR_BUTTON: Size = { width: 12, height: 12 };
export const isSamePlace = (one: Point, other: Point, { width, height }: Size = NEAR): boolean => Math.abs(one.x - other.x) <= width && Math.abs(one.y - other.y) <= height;

/** The place of an act in its window, which may be moved before the next one; null for one that goes where the keyboard is. */
export function placeIn({ x, y }: Point, act: HandAct | undefined): Point | null {
  const at = act && placesOf(act).at(0);
  return at ? { x: at.x - x, y: at.y - y } : null;
}

/** A part of a picture, and where in it the act goes; null for one that goes where the keyboard is. */
export interface Part {
  part: Area;
  at: Point | null;
}

/** How many pixels of the picture a point of the screen is. */
export const scaleOf = ({ picture: { size }, place }: Shot): number => size.width / present(place, 'the place of a picture').width;

const inPicture = ({ picture: { size }, place }: Shot, at: Point): Point => present(new ShotMap(size, present(place, 'the place of a picture')).toImage(at), 'a place in the picture');

/** So many pixels of a picture around a point of the screen, or what there is of them. */
export function partAround(shot: Shot, at: Point, by: Size): Part & { at: Point } {
  const { size } = shot.picture;
  const middle = inPicture(shot, at);
  const [halfX, halfY] = [Math.ceil(by.width / 2), Math.ceil(by.height / 2)];
  const [x, y] = [Math.max(0, middle.x - halfX), Math.max(0, middle.y - halfY)];
  const part = { x, y, width: Math.min(size.width, middle.x + halfX) - x, height: Math.min(size.height, middle.y + halfY) - y };
  return { part, at: { x: middle.x - x, y: middle.y - y } };
}

/** The same, as large as that is on the screen, in points. */
function partOnScreen(shot: Shot, at: Point, { width, height }: Size): Part {
  const by = scaleOf(shot);
  return partAround(shot, at, { width: width * by, height: height * by });
}

/** What the user is shown of an act: each place it goes to, or all of the window. */
export function shownParts(shot: Shot, act: HandAct): Part[] {
  const places = placesOf(act);
  return places.length ? places.map((at) => partOnScreen(shot, at, places.length > 1 ? HALF : SHOWN)) : [{ part: shot.part, at: null }];
}

/** Where an act goes in all of the window, as parts of its sides, from 0 to 1. */
export const placesInWindow = (shot: Shot, act: HandAct): Point[] =>
  placesOf(act).map((at) => {
    const { x, y } = inPicture(shot, at);
    return { x: (x - shot.part.x) / shot.part.width, y: (y - shot.part.y) / shot.part.height };
  });

/** A part is looked at in so many pieces, across and down. With fewer than some that differ it says nothing of where it is, as in an empty field with its cursor. */
const PIECES = 4;
const DIFFERENT = 3;

function saysNothing({ picture }: Shot, { part }: Part): boolean {
  const size = { width: Math.max(1, Math.floor(part.width / PIECES)), height: Math.max(1, Math.floor(part.height / PIECES)) };
  const pieces = Array.from({ length: PIECES * PIECES }, (_, index) => {
    const [across, down] = [index % PIECES, Math.floor(index / PIECES)];
    return picture.pixels({ x: part.x + across * size.width, y: part.y + down * size.height, ...size }).toString('latin1');
  });
  return new Set(pieces).size < DIFFERENT;
}

function isAlike(before: Shot, now: Shot, parts: readonly Part[]): boolean {
  const { size } = before.picture;
  const isSame = before.window !== null && now.window !== null && isSameWindow(now.window, before.window) && size.width === now.picture.size.width && size.height === now.picture.size.height;
  return isSame && parts.every(({ part }) => before.picture.pixels(part).equals(now.picture.pixels(part)));
}

/** Whether the window is where it was, and looks as it did around these places. */
export const isStill = (before: Shot, now: Shot, act: HandAct): boolean =>
  isAlike(
    before,
    now,
    placesOf(act).map((at) => partOnScreen(before, at, AROUND)),
  );

/** What the user is shown, and all of the window where a part of that looks like any other place. */
const telling = (shown: Shot, parts: Part[]): Part[] => (parts.some((part) => saysNothing(shown, part)) ? [...parts, { part: shown.part, at: null }] : parts);

export const isUnchanged = (before: Shot, now: Shot, act: HandAct): boolean => isAlike(before, now, telling(before, shownParts(before, act)));

/** All of the window but for what is right around the place of an act: a button may look pressed, and nothing come of it. */
function besides(shot: Shot, act: HandAct | null): Part[] {
  const { part: all } = shot;
  const at = act && placesOf(act).at(0);
  if (!at) return [{ part: all, at: null }];
  const {
    part: { x, y, width, height },
  } = partOnScreen(shot, at, AROUND);
  const [right, bottom] = [x + width, y + height];
  return [
    { ...all, height: y - all.y },
    { ...all, y: bottom, height: all.y + all.height - bottom },
    { x: all.x, y, width: x - all.x, height },
    { x: right, y, width: all.x + all.width - right, height },
  ]
    .filter((part) => part.width > 0 && part.height > 0)
    .map((part) => ({ part, at: null }));
}

/** `act`: null for a wait. */
export const isUnchangedBeside = (before: Shot, now: Shot, act: HandAct | null): boolean => isAlike(before, now, besides(before, act));

/** How often what the user was shown is looked for: a cursor that blinks is there every other time. */
const LOOKS = 8;

/** `again` takes another picture, a moment later. */
interface Taking<Taken> {
  first: Taken;
  again: () => Promise<Taken>;
}

async function takenAs<Taken extends Shot>(shown: Shot, parts: readonly Part[], { first, again }: Taking<Taken>): Promise<Taken | null> {
  let taken = first;
  for (let look = 0; look < LOOKS && !isAlike(shown, taken, parts); look += 1) taken = await again();
  return isAlike(shown, taken, parts) ? taken : null;
}

/** The picture in which the place of an act is as the user saw it, or all of the window where that place looks like any other; null when none comes. */
export const asShown = <Taken extends Shot>(shown: Shot, act: HandAct, taking: Taking<Taken>): Promise<Taken | null> => takenAs(shown, telling(shown, shownParts(shown, act)), taking);

/** The same, for one place that nothing is done to. */
export const placeAsShown = <Taken extends Shot>(shown: Shot, at: Point, taking: Taking<Taken>): Promise<Taken | null> => takenAs(shown, telling(shown, [partOnScreen(shown, at, SHOWN)]), taking);
