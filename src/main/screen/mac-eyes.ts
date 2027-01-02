// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The eyes on a Mac: the program that sees (mac-program.ts), and never the app
// itself, which has no permission to record the screen and asks for none. The
// program holds the limits of looks.ts too, whoever asks it: what it refuses
// here is what changed since they were checked.
//
// The first time, the user has two more things to do after their yes: give the
// program the permission of macOS, and unlock it with Touch ID or their password.
// What a phone signed for (signed-yes.ts) is open in it already.

import type { NativeImage } from 'electron';
import { isList, isRecord } from '../../common/unknown-values';
import { windowUnder, type Area, type Point, type Size } from './coordinates';
import { DEBUGGED } from './debugged';
import type { Eyes, Picture, SeenDisplay, SeenWindow, Wanted } from './eyes';
import { haveTurnedOn, missingFor, turnOn } from './mac-permissions';
import { whyOf, type MacAnswer, type MacCommand, type MacProgram } from './mac-program';
import { notSeen, UNLOCK_BY_HAND, type WhyNotSeen } from './not-seen';
import { ImagePicture } from './picture';
import { NotUnlocked, newCode } from './unlock';

/** The user looks for their finger, or types a password. */
const UNLOCK_MS = 2 * 60 * 1000;
/** After a no there, before the system may ask again. The program has the same rest, and loses it when it ends. */
export const REST_AFTER_NO_MS = 30 * 1000;
const UNREAD = 'The windows on the screen could not be read';

/** The same words for an agent and for the user. */
const toBoth = (why: string): WhyNotSeen => [why, why];
/** What whoever looks is told, by what the program says. */
const WHY: Partial<Record<string, WhyNotSeen>> = {
  'screen-locked': toBoth(`The screen is locked, so nothing was looked at. ${UNLOCK_BY_HAND}`),
  'not-allowed': ['The yes of the user has ended, so nothing was looked at. To look again, call look_at_screen.', 'The look had ended, so nothing was looked at. Ask again.'],
  private: ['A password manager is on the screen, so nothing was looked at. The user has to close or hide it first.', 'A password manager is on the screen, so nothing was looked at. Close or hide it first.'],
  debugged: toBoth(DEBUGGED),
  often: toBoth('This was asked too often. Wait a minute.'),
};
const FAILED = toBoth('Axiboard could not look at the screen.');
const RESTS: WhyNotSeen = ['The user cancelled the unlocking of the screen a moment ago. Wait a minute before you ask again.', 'You cancelled the unlocking of the screen a moment ago. Wait a minute before you ask again.'];
const LOCKED_MEANWHILE = 'The screen was locked again meanwhile, so nothing was looked at.';
/** To act, it is the user who reads it, in the plan. */
const lockedMeanwhile = (isToAct: boolean): WhyNotSeen => (isToAct ? toBoth(`${LOCKED_MEANWHILE} To go on, press Try again.`) : [`${LOCKED_MEANWHILE} To look again, call look_at_screen.`, `${LOCKED_MEANWHILE} Ask again.`]);

interface MacEyesDeps {
  program: Pick<MacProgram, 'ask' | 'stop' | 'leave' | 'isUnlocked' | 'isUnlockedToAct' | 'isDebugged' | 'signedFor'>;
  nativeImage: { createFromBitmap(pixels: Buffer, size: Size): NativeImage };
  /** What the program is called in the settings of macOS. */
  name: string;
  now?: () => number;
}

const areText = (...values: unknown[]): boolean => values.every((value) => typeof value === 'string');
const areNumbers = (...values: unknown[]): boolean => values.every((value) => typeof value === 'number');
const isArea = (value: unknown): value is Area => isRecord(value) && areNumbers(value.x, value.y, value.width, value.height);

interface ToldWindow {
  id: string;
  app: string;
  bundle?: string;
  title?: string;
  area: Area;
  isPlain: boolean;
  isOurs: boolean;
  isPrivate?: boolean;
}
const isTold = (value: unknown): value is ToldWindow => isRecord(value) && areText(value.id, value.app, value.title ?? '', value.bundle ?? '') && isArea(value.area) && typeof value.isPlain === 'boolean' && typeof value.isOurs === 'boolean' && typeof (value.isPrivate ?? false) === 'boolean';

/** The program tells the titles only of what the user let: any other window has the name of its program, and the bars of the system have none. */
const seen = ({ id, app, bundle, title, area, isPlain, isOurs, isPrivate }: ToldWindow): SeenWindow => ({
  id,
  app,
  ...(bundle ? { program: bundle } : {}),
  title: title ?? (isPlain ? app : ''),
  area,
  isOurs,
  ...(isPrivate ? { isPrivate } : {}),
});

export class MacEyes implements Eyes {
  readonly sees = 'windows';
  private readonly deps: MacEyesDeps;
  private refusedAt: number | null = null;

  constructor(deps: MacEyesDeps) {
    this.deps = deps;
  }

  unlockCode(wanted: Wanted, isToAct: boolean): string | null {
    if (this.deps.program.isDebugged) notSeen(toBoth(DEBUGGED));
    if (this.isUnlocked(isToAct) || this.deps.program.signedFor.has(wanted, isToAct)) return null;
    if (this.refusedAt !== null && this.now() < this.refusedAt + REST_AFTER_NO_MS) notSeen(RESTS);
    return newCode();
  }

  async open(wanted: Wanted, code: string | null, isToAct: boolean): Promise<void> {
    if (this.deps.program.signedFor.has(wanted, isToAct)) return;
    await this.unlock(code, isToAct);
    await this.ask(wanted.kind === 'app' ? { do: 'allow', app: wanted.app } : { do: 'allow', display: true });
  }

  close(): void {
    this.deps.program.stop();
  }

  /** The program knows no other way to forget what was unlocked than to end; the next question starts it again. */
  lock(): void {
    this.deps.program.leave();
  }

  async windows(): Promise<SeenWindow[]> {
    const {
      fields: { windows },
    } = await this.ask({ do: 'windows' });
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

  private isUnlocked(isToAct: boolean): boolean {
    const { program } = this.deps;
    return isToAct ? program.isUnlockedToAct : program.isUnlocked;
  }

  private async unlock(code: string | null, isToAct: boolean): Promise<void> {
    if (this.isUnlocked(isToAct)) return;
    // Never asked with a code the user did not read before.
    if (code === null) return notSeen(lockedMeanwhile(isToAct));
    const command: MacCommand = { do: isToAct ? 'unlock-hands' : 'unlock', code };
    if (!(await this.missingTo(command))) return;
    // A permission that was given while the program runs counts from its next start.
    this.deps.program.leave();
    const missing = await this.missingTo(command);
    if (!missing) return;
    await this.ask(missing.ask);
    notSeen(isToAct ? toBoth(turnOn(missing, this.deps.name)) : haveTurnedOn(missing, this.deps.name));
  }

  /** Has the user unlock it, once for as long as it runs. What macOS does not let it do yet; null once it is unlocked. */
  private async missingTo(command: MacCommand): Promise<ReturnType<typeof missingFor>> {
    try {
      await this.deps.program.ask(command, UNLOCK_MS);
      return null;
    } catch (err) {
      const missing = missingFor(whyOf(err));
      if (missing) return missing;
      if (whyOf(err) !== 'not-unlocked') return this.refuse(err);
      this.refusedAt = this.now();
      throw new NotUnlocked();
    }
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : performance.now();
  }

  private async ask(command: MacCommand): Promise<MacAnswer> {
    try {
      return await this.deps.program.ask(command);
    } catch (err) {
      return this.refuse(err);
    }
  }

  private refuse(err: unknown): never {
    return notSeen(WHY[whyOf(err)] ?? FAILED);
  }

  /** The picture in an answer, when it is whole. */
  private pictureIn({ fields: { width, height }, body }: MacAnswer): Picture | null {
    if (typeof width !== 'number' || typeof height !== 'number') return null;
    const isWhole = width > 0 && height > 0 && body.length === width * height * 4;
    return isWhole ? new ImagePicture(this.deps.nativeImage.createFromBitmap(body, { width, height })) : null;
  }
}
