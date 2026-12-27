// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys Axiboard may press, and the text it may type. The keys are a list of
// those that stay in the program they are pressed in: anything else is refused,
// so what opens a program, changes window or belongs to the system needs no list
// of its own. What the system does with a key that is not here nobody has to
// know. A few are for one program of one system, and are refused in any other,
// here and in the program of the Mac: elsewhere they do something else. Text goes as letters, never as keys: a line end in it would press Enter.

import { refuse } from '../session-control-messages';
import allowed from './allowed-keys.json';

/** 'main' is ⌘ on a Mac and Ctrl elsewhere: what each has for the same thing. */
export type Modifier = 'main' | 'shift' | 'alt';
export interface Keys {
  with: Modifier[];
  key: string;
}

export const MOST_LETTERS = 500;

const MODIFIERS = new Map<string, Modifier>(Object.entries({ ctrl: 'main', control: 'main', cmd: 'main', command: 'main', '⌘': 'main', shift: 'shift', '⇧': 'shift', alt: 'alt', option: 'alt', opt: 'alt', '⌥': 'alt' }));
const SAME = new Map(
  Object.entries({
    return: 'enter',
    esc: 'escape',
    del: 'delete',
    pgup: 'pageup',
    pgdn: 'pagedown',
    spacebar: 'space',
    arrowup: 'up',
    arrowdown: 'down',
    arrowleft: 'left',
    arrowright: 'right',
  }),
);

/** What each set of modifiers may be held with, by their names in this order. The program of the Mac goes by the same list (mac/screen). */
type Lists = Readonly<Record<string, readonly string[]>>;
const ORDER: readonly Modifier[] = ['main', 'shift', 'alt'];
const has = (lists: Lists, { with: held, key }: Keys): boolean => new Map(Object.entries(lists)).get(held.join('+'))?.includes(key) === true;
/** The programs of this system that have these keys for themselves. */
const programsWith = (keys: Keys): string[] => allowed.only.filter((each) => each.system === process.platform && has(each.keys, keys)).map(({ program }) => program);

/** Whether they may be pressed in this program, by the id that its system gives it. */
export const mayPress = (keys: Keys, program: string | undefined): boolean => has(allowed.anywhere, keys) || programsWith(keys).some((each) => each === program);

/** As Electron writes them, which looks at no capitals: to ask it whether Axiboard itself answers them, whichever program they are pressed in. */
export function asAccelerator({ with: held, key }: Keys, platform: string): string {
  const main = platform === 'darwin' ? 'Super' : 'Control';
  return [...held.map((modifier) => (modifier === 'main' ? main : modifier)), key].join('+');
}

/** What a program does with "paste" is what the user had copied, unless this was pressed before. */
const COPIES: readonly string[] = ['c', 'x'];
export const isPaste = ({ with: held, key }: Keys): boolean => key === 'v' && held.includes('main');
export const isCopy = ({ with: held, key }: Keys): boolean => COPIES.includes(key) && held.includes('main');

const ONE_LETTER = /^.$/u;

/** One key, with those held under it: "ctrl+c". */
export function readKeys(said: string): Keys {
  const end = said.lastIndexOf('+');
  const named = said
    .slice(end + 1)
    .trim()
    .toLowerCase();
  const key = SAME.get(named) ?? named;
  const parts = end < 0 ? [] : said.slice(0, end).toLowerCase().split('+');
  const held = parts.map((part) => MODIFIERS.get(part.trim()));
  const using = ORDER.filter((modifier) => held.includes(modifier));
  if (using.length !== parts.length) return refuse(`"${said}" may not be pressed.`);
  if (!using.includes('main') && ONE_LETTER.test(key)) refuse('A letter is not a key to press: use "type".');
  const keys = { with: using, key };
  if (!has(allowed.anywhere, keys) && !programsWith(keys).length) refuse(`"${said}" may not be pressed. One key at a time, and only what stays in the program.`);
  return keys;
}

const NOT_LETTERS = /[\p{Cc}\p{Cs}\u2028\u2029]/u;
/** What turns a text around, or hides in it: the user would say yes to another text than the one they read. */
const UNSEEN = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/u;
/** One that is made of several has some of those in it. By its name, as the compiler does not know "v" yet. */
const EMOJI = new RegExp('\\p{RGI_Emoji}', 'gv');

export function readText(text: string): string {
  if (!text) refuse('There is no text to type.');
  if (text.length > MOST_LETTERS) refuse(`Up to ${MOST_LETTERS} letters at a time.`);
  if (NOT_LETTERS.test(text)) refuse('A line end, a tab and the like are not letters: use "keys" for them.');
  if (UNSEEN.test(text.replace(EMOJI, ' '))) refuse('There is a character in it that nobody sees, such as one that turns the text around: leave it out.');
  return text;
}
