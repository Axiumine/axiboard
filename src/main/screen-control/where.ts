// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the system says is where an act goes, asked right before it: the window
// that would get it, and what is under the point or has the keyboard.

import type { HandAct } from '../hands/acts';
import type { Hands } from '../hands/hands';
import type { Target } from '../hands/native';
import type { On } from '../hands/performer';
import type { Point } from '../screen/coordinates';
import type { SeenWindow } from '../screen/eyes';
import type { Known } from './caution';
import { placesOf } from './same-place';

/** The hands, with what only some systems can say: where one of these is left out, or answers null, nobody knows. */
export type SystemHands = Omit<Hands, 'whatIs' | 'clipboardCount'> & {
  whatIs?(at: Point | null): Promise<Known | null>;
  /** How often the clipboard changed: never what is in it. */
  clipboardCount?(): Promise<number | null>;
};

/** What a window needs to come to the front, and how often it is looked for. */
const RAISE_MS = 80;
const RAISES = 6;

/** What is at each place of an act, or has the keyboard; null where the system does not say. The names are the user's to read: no log has them, nor whoever thinks. */
export async function thingsAt(hands: Pick<SystemHands, 'whatIs'>, act: HandAct): Promise<(Known | null)[]> {
  const places = placesOf(act);
  return Promise.all((places.length ? places : [null]).map(async at => await hands.whatIs?.(at) ?? null));
}

/** The window of the picture, where the act goes: brought to the front when it is not; null when it does not come. */
export async function inFront(hands: Pick<Hands, 'under' | 'front' | 'raise'>, act: HandAct, { id, app }: Pick<SeenWindow, 'id' | 'app'>, sleep: (ms: number) => Promise<void>): Promise<On | null> {
  // A menu is a window of its own, over the one it is of.
  const isIts = (target: Target | null): target is Target => target !== null && (target.id === id || (target.isMenu === true && (target.of ? target.of === id : target.app === app)));
  const at = placesOf(act).at(0);
  const there = (): Promise<Target | null> => (at ? hands.under(at) : hands.front());
  let target = await there();
  if (!isIts(target)) await hands.raise(id);
  for (let look = 0; look < RAISES && !isIts(target); look += 1) {
    await sleep(RAISE_MS);
    target = await there();
  }
  return isIts(target) ? { id, app } : null;
}
