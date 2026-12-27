// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one act that waits for the user's click, or has it: what they are shown of
// it, and that their yes is for it and for nothing else. The picture is shown as
// it is, since what whoever thinks calls a thing proves nothing. It is in memory
// alone, for the frame alone: no log, no phone and nobody who thinks gets it.

import { present } from '../../common/present';
import type { ControlNow } from '../../common/ipc/screen-control-api';
import type { Keys, Modifier } from '../hands/keys';
import { inQuotes, visible } from '../manage/confirm-text';
import type { Area, Size } from '../screen/coordinates';
import type { Shot } from '../screen/shots';
import { mimeTypeOf } from '../tool-image';
import type { Doubt, Meant } from './caution';
import { placesInWindow, scaleOf, shownParts, type Part } from './same-place';

type Asks = NonNullable<ControlNow['asks']>;
/** An act, and the picture it was shown on. */
export interface Asked {
  meant: Meant;
  shot: Shot;
}

/** A click this soon after the question was on its way to something else. */
const READ_MS = 600;
/** All of a window is shown no larger than this, in points of the screen: by itself, or beside a part of it. */
const WINDOW: Size = { width: 320, height: 160 };
const SMALL: Size = { width: 150, height: 100 };

/** As the user's own keyboard has them. */
const ON_A_MAC: Readonly<Record<Modifier, string>> = { main: 'Cmd', shift: 'Shift', alt: 'Option' };
const ELSEWHERE: Readonly<Record<Modifier, string>> = { main: 'Ctrl', shift: 'Shift', alt: 'Alt' };
export function saysKeys({ with: held, key }: Keys, platform: string): string {
  const names = platform === 'darwin' ? ON_A_MAC : ELSEWHERE;
  return [...held.map((each) => names[each]), key.length === 1 ? key.toUpperCase() : key].join('+');
}

/** `within`: as large as there is room for, or as it is. */
function imageOf(shot: Shot, part: Area, within: Size | null): { image: string; width: number } {
  const scale = scaleOf(shot);
  const by = within ? Math.min(1, (within.width * scale) / part.width, (within.height * scale) / part.height) : 1;
  const size = { width: Math.max(1, Math.round(part.width * by)), height: Math.max(1, Math.round(part.height * by)) };
  const bytes = shot.picture.encode(part, size);
  return {
    image: `data:${present(mimeTypeOf(bytes), 'the kind of a picture')};base64,${bytes.toString('base64')}`,
    width: Math.round(size.width / scale),
  };
}

const seenOf = (shot: Shot, { part, at }: Part): Asks['seen'][number] => ({ ...imageOf(shot, part, at ? null : WINDOW), at: at && { x: at.x / part.width, y: at.y / part.height } });

/** The title is as others wrote it. */
function whereOf({ meant: { act }, shot }: Asked): Asks['where'] {
  const { app, title } = present(shot.window, 'the window of a picture');
  const places = placesInWindow(shot, act);
  return { app: inQuotes(app), title: inQuotes(title), whole: places.length ? { ...imageOf(shot, shot.part, SMALL), places } : null };
}

const shownOf = (asked: Asked, { may, warns }: Doubt): Asks => {
  const {
    meant: { name, act, target, things },
    shot,
  } = asked;
  return {
    name,
    target: inQuotes(target),
    isCalled: things
      .map((thing) => inQuotes(thing?.name ?? ''))
      .filter(Boolean)
      .join(' → '),
    keys: act.act === 'keys' ? saysKeys(act.keys, process.platform) : '',
    text: act.act === 'type' ? visible(act.text) : '',
    may: [...may],
    warns: [...warns],
    seen: shownParts(shot, act).map((part) => seenOf(shot, part)),
    where: whereOf(asked),
  };
};

export class Pending {
  #asked: (Asked & { shown: Asks; since: number; isYes: boolean }) | null = null;

  get shown(): Asks | null {
    return this.#asked?.shown ?? null;
  }

  ask(asked: Asked, doubt: Doubt, now: number): void {
    this.#asked = { ...asked, shown: shownOf(asked, doubt), since: now, isYes: false };
  }

  /** The user's click: whether it counts. */
  sayYes(now: number): boolean {
    const asked = this.#asked;
    if (!asked || asked.isYes || now - asked.since < READ_MS) return false;
    asked.isYes = true;
    return true;
  }

  /** The plan was paused, or goes on: the question goes with its pause, and a yes with the next one. Answers what the user went on without. */
  follow(mayGoOn: boolean): { meant: Meant; shown: Asks } | null {
    const asked = this.#asked;
    if (asked?.isYes !== mayGoOn) this.#asked = null;
    return asked && mayGoOn && !asked.isYes ? asked : null;
  }

  /** What has the user's yes, once, with what they were told before it. */
  take(): Asked | null {
    const asked = this.#asked;
    this.#asked = null;
    return asked?.isYes ? { ...asked, meant: { ...asked.meant, yes: asked.shown.warns } } : null;
  }
}
