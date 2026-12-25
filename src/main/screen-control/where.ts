// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the system says is where an act goes, asked right before it: the window
// that would get it, and what is under the point or has the keyboard.

import type { HandAct } from '../hands/acts';
import type { Hands, Thing } from '../hands/hands';
import { mayPress } from '../hands/keys';
import type { Target } from '../hands/native';
import type { On } from '../hands/performer';
import type { SeenWindow } from '../screen/eyes';
import { inFilesOf, type InFiles } from './file-managers';
import { placesOf } from './same-place';

/** What a window needs to come to the front, and how often it is looked for. */
const RAISE_MS = 80;
const RAISES = 6;

/** What is at each place of an act, or has the keyboard; null where the system does not say. The names are the user's to read: no log has them, nor whoever thinks. */
export async function thingsAt(hands: Pick<Hands, 'whatIs'>, act: HandAct): Promise<(Thing | null)[]> {
  const places = placesOf(act);
  return Promise.all((places.length ? places : [null]).map(async at => await hands.whatIs?.(at) ?? null));
}

/** `whyNot`: the act goes to what runs what is written in it, or may be that; or its keys are for another program. `inFiles`: what of a file manager it goes to. */
export interface InFront { on: On; whyNot: 'address' | 'keys' | null; inFiles: InFiles | null }

function whyNotIn({ files, program }: Target, act: HandAct): InFront['whyNot'] {
  if (files === 'address') return files;
  return act.act === 'keys' && !mayPress(act.keys, program) ? 'keys' : null;
}

/** The window of the picture, where the act goes: brought to the front when it is not; null when it does not come. */
export async function inFront(hands: Pick<Hands, 'under' | 'front' | 'raise'>, act: HandAct, { id, app }: Pick<SeenWindow, 'id' | 'app'>, sleep: (ms: number) => Promise<void>): Promise<InFront | null> {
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
  return isIts(target) ? { on: { id, app }, whyNot: whyNotIn(target, act), inFiles: inFilesOf(target) } : null;
}
