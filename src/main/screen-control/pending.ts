// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one act that waits for the user's click, or has it: what they are shown of
// it, and that their yes is for it and for nothing else. The picture is shown as
// it is, since what whoever thinks calls a thing proves nothing. It is in memory
// alone, for the frame alone: no log, no phone and nobody who thinks gets it.

import { present } from '../../common/present';
import type { ControlNow } from '../../common/ipc/screen-control-api';
import { inQuotes, visible } from '../manage/confirm-text';
import type { Lasting } from '../manage/risk-words';
import type { Shot } from '../screen/shots';
import { mimeTypeOf } from '../tool-image';
import type { Meant } from './caution';
import { scaleOf, shownParts, type Part } from './same-place';

type Asks = NonNullable<ControlNow['asks']>;
/** An act, and the picture it was shown on. */
export interface Asked { meant: Meant; shot: Shot }

/** A click this soon after the question was on its way to something else. */
export const READ_MS = 600;
/** A whole window is shown no larger than this, in points of the screen. */
const WINDOW = { width: 320, height: 120 };

function imageOf(shot: Shot, { part, at }: Part): Asks['seen'][number] {
  const scale = scaleOf(shot);
  const by = at ? 1 : Math.min(1, (WINDOW.width * scale) / part.width, (WINDOW.height * scale) / part.height);
  const size = { width: Math.max(1, Math.round(part.width * by)), height: Math.max(1, Math.round(part.height * by)) };
  const bytes = shot.picture.encode(part, size);
  return {
    image: `data:${present(mimeTypeOf(bytes), 'the kind of a picture')};base64,${bytes.toString('base64')}`,
    width: Math.round(size.width / scale), at: at && { x: at.x / part.width, y: at.y / part.height },
  };
}

const shownOf = ({ meant: { name, act, target, things }, shot }: Asked, may: readonly Lasting[]): Asks => ({
  name, target: inQuotes(target), isCalled: things.map(thing => inQuotes(thing?.name ?? '')).filter(Boolean).join(' → '),
  keys: act.act === 'keys' ? [...act.keys.with, act.keys.key].join('+') : '', text: act.act === 'type' ? visible(act.text) : '',
  may: [...may], seen: shownParts(shot, act).map(part => imageOf(shot, part)),
});

export class Pending {
  #asked: (Asked & { shown: Asks; since: number; isYes: boolean }) | null = null;

  get shown(): Asks | null {
    return this.#asked?.shown ?? null;
  }

  /** `may`: what it may lead to, as far as its names say. */
  ask(asked: Asked, may: readonly Lasting[], now: number): void {
    this.#asked = { ...asked, shown: shownOf(asked, may), since: now, isYes: false };
  }

  /** The user's click: whether it counts. */
  sayYes(now: number): boolean {
    const asked = this.#asked;
    if (!asked || asked.isYes || now - asked.since < READ_MS) return false;
    asked.isYes = true;
    return true;
  }

  /** The plan was paused, or goes on: the question goes with its pause, and a yes with the next one. Answers what the user went on without. */
  follow(mayGoOn: boolean): Meant | null {
    const asked = this.#asked;
    if (asked?.isYes !== mayGoOn) this.#asked = null;
    return asked && mayGoOn && !asked.isYes ? asked.meant : null;
  }

  /** What has the user's yes, once. */
  take(): Asked | null {
    const asked = this.#asked;
    this.#asked = null;
    return asked?.isYes ? asked : null;
  }
}
