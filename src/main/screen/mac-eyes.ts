// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The eyes on a Mac: the program that sees (mac-program.ts), and never the app
// itself, which has no permission to record the screen and asks for none. The
// program holds the limits of looks.ts too, whoever asks it: what it refuses
// here is what changed since they were checked.
//
// The first time, the user has two more things to do after their yes: give the
// program the permission of macOS, and unlock it with Touch ID or their password.

import type { NativeImage } from 'electron';
import { isList, isRecord } from '../../common/unknown-values';
import { refuse } from '../session-control-messages';
import { windowUnder, type Area, type Point, type Size } from './coordinates';
import type { Eyes, Picture, SeenDisplay, SeenWindow, Wanted } from './eyes';
import { whyOf, type MacAnswer, type MacCommand, type MacProgram } from './mac-program';
import { ImagePicture } from './picture';

/** The user looks for their finger, or types a password. */
const UNLOCK_MS = 2 * 60 * 1000;
const UNREAD = 'The windows on the screen could not be read';

/** What the agent is told, by what the program says. */
const WHY: Partial<Record<string, string>> = {
  'screen-locked': 'The screen is locked, so nothing was looked at.',
  'not-unlocked': 'The user did not unlock it with Touch ID or the password of the Mac, so nothing was looked at.',
  'not-allowed': 'The yes of the user has ended, so nothing was looked at. To look again, call look_at_screen.',
  'private': 'A password manager is on the screen, so nothing was looked at. The user has to close or hide it first.',
  'often': 'This was asked too often. Wait a minute.',
};
const FAILED = 'Axiboard could not look at the screen.';

interface MacEyesDeps {
  program: Pick<MacProgram, 'ask' | 'stop' | 'leave'>;
  nativeImage: { createFromBitmap(pixels: Buffer, size: Size): NativeImage };
  /** What the program is called in the settings of macOS. */
  name: string;
}

const areText = (...values: unknown[]): boolean => values.every(value => typeof value === 'string');
const areNumbers = (...values: unknown[]): boolean => values.every(value => typeof value === 'number');
const isArea = (value: unknown): value is Area => isRecord(value) && areNumbers(value.x, value.y, value.width, value.height);

interface ToldWindow { id: string; app: string; bundle?: string; title?: string; area: Area; isPlain: boolean; isOurs: boolean }
const isTold = (value: unknown): value is ToldWindow => isRecord(value) 
  && areText(value.id, value.app, value.title ?? '', value.bundle ?? '') && isArea(value.area)
  && typeof value.isPlain === 'boolean' && typeof value.isOurs === 'boolean';

/** Until the program is unlocked it tells no title: a window has the name of its program, and the bars of the system have none. */
const seen = ({ id, app, bundle, title, area, isPlain, isOurs }: ToldWindow): SeenWindow => ({
  id, app, ...(bundle ? { program: bundle } : {}), title: title ?? (isPlain ? app : ''), area, isOurs,
});

export class MacEyes implements Eyes {
  readonly sees = 'windows';
  private readonly deps: MacEyesDeps;

  constructor(deps: MacEyesDeps) {
    this.deps = deps;
  }

  async open(wanted: Wanted): Promise<void> {
    await this.unlock();
    await this.ask(wanted.kind === 'app' ? { do: 'allow', app: wanted.app } : { do: 'allow', display: true });
  }

  close(): void {
    this.deps.program.stop();
  }

  async windows(): Promise<SeenWindow[]> {
    const { fields: { windows } } = await this.ask({ do: 'windows' });
    if (!isList(windows) || !windows.every(isTold)) throw new Error(UNREAD);
    return windows.map(seen);
  }

  async windowAt(point: Point): Promise<SeenWindow | null> {
    return windowUnder(await this.windows(), point);
  }

  async lookAt({ id }: SeenWindow): Promise<Picture | null> {
    try {
      return this.pictureIn(await this.deps.program.ask({ do: 'look', window: id }));
    } catch (err) {
      return whyOf(err) === 'gone' ? null : this.refuse(err);
    }
  }

  async lookAtDisplay(): Promise<SeenDisplay | null> {
    const answer = await this.ask({ do: 'look-at-display' });
    const picture = this.pictureIn(answer);
    const { area } = answer.fields;
    return picture && isArea(area) ? { picture, area } : null;
  }

  lookAtPicked(): Promise<null> {
    return Promise.resolve(null);
  }

  private async unlock(): Promise<void> {
    if (await this.isUnlocked()) return;
    // A permission that was given while the program runs counts from its next start.
    this.deps.program.leave();
    if (await this.isUnlocked()) return;
    await this.ask({ do: 'ask-permission' });
    refuse(`macOS does not let Axiboard look at the screen yet. The user has to turn on "${this.deps.name}" in System Settings › Privacy & Security › Screen & System Audio Recording. To look again after that, call look_at_screen.`);
  }

  /** Has the user unlock it, once for as long as it runs; false without the permission of macOS. */
  private async isUnlocked(): Promise<boolean> {
    try {
      await this.deps.program.ask({ do: 'unlock' }, UNLOCK_MS);
      return true;
    } catch (err) {
      return whyOf(err) === 'no-permission' ? false : this.refuse(err);
    }
  }

  private async ask(command: MacCommand): Promise<MacAnswer> {
    try {
      return await this.deps.program.ask(command);
    } catch (err) {
      return this.refuse(err);
    }
  }

  private refuse(err: unknown): never {
    return refuse(WHY[whyOf(err)] ?? FAILED);
  }

  /** The picture in an answer, when it is whole. */
  private pictureIn({ fields: { width, height }, body }: MacAnswer): Picture | null {
    if (typeof width !== 'number' || typeof height !== 'number') return null;
    const isWhole = width > 0 && height > 0 && body.length === width * height * 4;
    return isWhole ? new ImagePicture(this.deps.nativeImage.createFromBitmap(body, { width, height })) : null;
  }
}
