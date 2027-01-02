// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a phone and the program that sees the screen of a Mac say to each other
// (mac/screen/source/Phones.swift), on the phone's side: the code of its
// key, which both show, and what a text that is to be signed is for.
// The phone reads that out of the very bytes it signs, and not out of what
// whoever asks says of them.

/** SHA-512, which each side brings. */
type Hash = (bytes: Uint8Array) => Uint8Array;

/** What is said yes to. `app`: null for all that is on the screen. */
type SignedWish = { computer: string; app: string | null; hands: boolean; minutes: number };

const CODE = 'axiboard-screen-code-1';
const YES = 'axiboard-screen-yes';
const KNOWN = new Set(['for', 'version', 'computer', 'app', 'display', 'hands', 'minutes', 'number']);

/** With no letter that passes for another. */
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const ROUNDS = 4096;

/** The code of a key, sixteen letters, four and four: the phone shows it, and so does the Mac before it takes the key. */
function codeOf(hash: Hash, key: Uint8Array): string {
  const first = Uint8Array.from(CODE, (letter) => letter.charCodeAt(0));
  const all = new Uint8Array(first.length + key.length);
  all.set(first);
  all.set(key, first.length);
  let sum = hash(all);
  for (let round = 1; round < ROUNDS; round++) sum = hash(sum);
  const letters = [...sum.slice(0, 16)].map((byte) => LETTERS.charAt(byte % LETTERS.length)).join('');
  return letters.replace(/(.{4})(?=.)/g, '$1 ');
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** A yes to the screen, with nothing in it that this phone has no words for. */
const isYes = (told: Record<string, unknown>): boolean => told.for === YES && told.version === 1 && Object.keys(told).every((name) => KNOWN.has(name));

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;

/** The app by its name, null for the whole display, undefined when it says neither or both. */
function appOf({ app, display }: Record<string, unknown>): string | null | undefined {
  if (typeof app === 'string' && app !== '') return display === undefined ? app : undefined;
  return app === undefined && display === true ? null : undefined;
}

/** What a text is for; null for one that this phone does not know whole: it then signs nothing. */
function wishIn(text: string): SignedWish | null {
  const told = parsed(text);
  if (!isRecord(told) || !isYes(told)) return null;
  const { computer, hands, minutes } = told;
  const app = appOf(told);
  if (app === undefined || typeof computer !== 'string' || typeof hands !== 'boolean' || !isCount(minutes)) return null;
  // Nobody says yes to the mouse and the keyboard in all that is on the screen.
  return app === null && hands ? null : { computer, app, hands, minutes };
}

/** In words, for whoever is about to sign. */
function wordsOf({ computer, app, hands, minutes }: SignedWish): string {
  const time = `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  if (app === null) return `Look at all that is on the screen of “${computer}” for ${time}`;
  return hands ? `Look at “${app}” on “${computer}”, and use the mouse and the keyboard in it, for ${time}` : `Look at “${app}” on “${computer}” for ${time}`;
}

export { codeOf, wishIn, wordsOf, type SignedWish };
