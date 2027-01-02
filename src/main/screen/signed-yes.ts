// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phones that may say yes to the screen of this Mac, and the yes they sign
// (mac/screen/source/Phones.swift). The app only carries what the two say to each
// other: the program writes what is signed, keeps the keys where only an
// administrator writes, and looks at the signature itself. So whoever plays the
// app, or a phone, can make no yes.
//
// Which key is that of a paired device is written in the settings, as a hint:
// one that is wrong is a signature that is refused.

import { fieldsOf, isList, isRecord } from '../../common/unknown-values';
import { whyOf, type MacCommand, type MacProgram } from './mac-program';
import type { Wish } from './signed-for';

/** A phone that may say yes, as the user reads it. */
export interface ScreenPhone {
  id: string;
  name: string;
}
export interface Signature {
  text: string;
  signature: string;
}
/** Why it was not done, in words for the user. */
export type Done = { ok: true } | { ok: false; why: string };

/** The administrator looks at the phone, and types a password. */
const ASKED_MS = 2 * 60 * 1000 + 5000;
const SETTING = 'screenPhones';

const WHY = new Map<string, string>([
  ['not-unlocked', 'It was cancelled on the Mac, so nothing changed.'],
  ['not-signed', 'The Mac did not take this signature: it came too late, or this phone may no longer say yes. Try again.'],
  ['no-phone', 'No phone may say yes to the screen of this Mac yet.'],
  ['screen-locked', 'The screen of the Mac is locked. Unlock it at the Mac first: no phone can.'],
  ['no-permission', 'macOS does not let Axiboard look at the screen yet. Turn it on at the Mac, in System Settings › Privacy & Security › Screen & System Audio Recording.'],
  ['no-accessibility', 'macOS does not let Axiboard use the mouse and the keyboard yet. Turn it on at the Mac, in System Settings › Privacy & Security › Accessibility.'],
  ['not-allowed', 'It is an app that Axiboard never uses.'],
  ['often', 'This was asked too often. Wait a minute.'],
  ['gone', 'That phone could not say yes any more.'],
  ['debugged', 'Axiboard runs with its inspector open, so nobody unlocks the screen from here.'],
]);
const FAILED = 'The Mac could not do it. Try again at the Mac.';

const isPhone = (value: unknown): value is ScreenPhone => isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string';
const phonesIn = (value: unknown): ScreenPhone[] => (isList(value) ? value.filter(isPhone).map(({ id, name }) => ({ id, name })) : []);
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

interface SignedYesDeps {
  /** Null where no program sees the screen: there is then no such yes. */
  program: Pick<MacProgram, 'ask' | 'signedFor' | 'isDebugged'> | null;
  settings: { getSetting: (key: string) => unknown; setSetting: (key: string, value: unknown) => void };
}

/** What the program is asked to hold open. */
const wished = ({ app, hands, minutes }: Wish): { hands: boolean; minutes: number } & ({ app: string } | { display: true }) => ({ ...(app === null ? { display: true } : { app }), hands, minutes });

export class SignedYes {
  private readonly deps: SignedYesDeps;
  /** Those it last told of. */
  private known: ScreenPhone[] | null = null;

  constructor(deps: SignedYesDeps) {
    this.deps = deps;
  }

  get isHere(): boolean {
    return this.deps.program !== null;
  }

  /** Those that may say yes; none when the program cannot tell. */
  async phones(): Promise<ScreenPhone[]> {
    const { program } = this.deps;
    if (!program) return [];
    try {
      this.known ??= phonesIn((await program.ask({ do: 'phones' })).fields.phones);
      return this.known;
    } catch {
      return [];
    }
  }

  /** The key of a paired device, when that may say yes. */
  async phoneOf(deviceId: string): Promise<ScreenPhone | null> {
    const id = this.keys()[deviceId];
    return (await this.phones()).find((phone) => phone.id === id) ?? null;
  }

  // --- A phone that is new, and one that goes ---

  /** It promises its key; answers the number that the program gives it back. */
  async meet(name: string, promise: string): Promise<{ number: string }> {
    return { number: textOf((await this.ask({ do: 'meet-phone', name, promise })).number) };
  }

  /** The key it promised: the system asks an administrator, with the digits that the phone shows too. */
  async add(deviceId: string, key: string, number: string): Promise<void> {
    const [phone] = phonesIn((await this.ask({ do: 'add-phone', key, number }, ASKED_MS)).phones);
    this.known = null;
    if (phone) this.deps.settings.setSetting(SETTING, { ...this.keys(), [deviceId]: phone.id });
  }

  /** The system asks an administrator. */
  async remove(id: string): Promise<Done> {
    try {
      await this.ask({ do: 'remove-phone', phone: id }, ASKED_MS);
      this.deps.settings.setSetting(SETTING, Object.fromEntries(Object.entries(this.keys()).filter(([, phone]) => phone !== id)));
      return { ok: true };
    } catch (err) {
      return { ok: false, why: err instanceof Error ? err.message : FAILED };
    } finally {
      this.known = null;
    }
  }

  /** A device that is no longer paired says yes to nothing. */
  async deviceIsGone(deviceId: string): Promise<void> {
    const phone = await this.phoneOf(deviceId);
    if (phone) await this.remove(phone.id);
  }

  // --- A yes ---

  /** What the device has to sign for this. */
  async textFor(wish: Wish): Promise<string> {
    return textOf((await this.ask({ do: 'text-to-sign', ...wished(wish) })).text);
  }

  /** Throws unless this device signed it. From then on the program lets what it is for. */
  async take(deviceId: string, { text, signature }: Signature, wish: Wish): Promise<void> {
    const phone = (await this.phoneOf(deviceId))?.id ?? '';
    await this.ask({ do: 'signed', phone, text, signature });
    this.deps.program?.signedFor.add(wish);
  }

  /** What was signed is of no use any more. */
  async takeBack({ app }: Wish): Promise<void> {
    await this.ask({ do: 'unsign', ...(app === null ? { display: true } : { app }) });
  }

  private keys(): Record<string, string> {
    return Object.fromEntries(Object.entries(fieldsOf(this.deps.settings.getSetting(SETTING))).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  }

  private async ask(command: MacCommand, within?: number): Promise<Record<string, unknown>> {
    const { program } = this.deps;
    if (!program) throw new Error(FAILED);
    try {
      return (await program.ask(command, within)).fields;
    } catch (err) {
      throw new Error(WHY.get(whyOf(err)) ?? FAILED, { cause: err });
    }
  }
}
