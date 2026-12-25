// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys Axiboard may press, and the text it may type. The keys are a list of
// those that stay in the program they are pressed in: anything else is refused,
// so what opens a program, changes window or belongs to the system needs no list
// of its own. What the system does with a key that is not here nobody has to
// know. Text goes as letters, never as keys: a line end in it would press Enter.

import { refuse } from '../session-control-messages';

/** 'main' is ⌘ on a Mac and Ctrl elsewhere: what each has for the same thing. */
export type Modifier = 'main' | 'shift' | 'alt';
export interface Keys { with: Modifier[]; key: string }

export const MOST_LETTERS = 500;

const MODIFIERS = new Map<string, Modifier>(Object.entries({ ctrl: 'main', control: 'main', cmd: 'main', command: 'main', '⌘': 'main', shift: 'shift', '⇧': 'shift', alt: 'alt', option: 'alt', opt: 'alt', '⌥': 'alt' }));
const SAME = new Map(Object.entries({
  return: 'enter', esc: 'escape', del: 'delete', pgup: 'pageup', pgdn: 'pagedown', spacebar: 'space', arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right',
}));

const MOVES = ['up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown'];
/** What each set of modifiers may be held with, by their names in this order. */
const ALLOWED = new Map<string, readonly string[]>(Object.entries({
  '': [...MOVES, 'enter', 'tab', 'escape', 'backspace', 'delete', 'space'],
  shift: [...MOVES, 'enter', 'tab'],
  main: ['a', 'b', 'c', 'f', 'i', 'l', 'n', 'o', 'r', 's', 't', 'u', 'v', 'x', 'y', 'z', 'up', 'down', 'left', 'right', 'home', 'end', 'backspace'],
  'main+shift': ['z', 'up', 'down', 'left', 'right', 'home', 'end'],
  alt: ['left', 'right'],
}));
const ORDER: readonly Modifier[] = ['main', 'shift', 'alt'];

/** What a program does with "paste" is what the user had copied, unless this was pressed before. */
const COPIES: readonly string[] = ['c', 'x'];
export const isPaste = ({ with: held, key }: Keys): boolean => key === 'v' && held.includes('main');
export const isCopy = ({ with: held, key }: Keys): boolean => COPIES.includes(key) && held.includes('main');

const ONE_LETTER = /^.$/u;

/** One key, with those held under it: "ctrl+c". */
export function readKeys(said: string): Keys {
  const end = said.lastIndexOf('+');
  const named = said.slice(end + 1).trim().toLowerCase();
  const key = SAME.get(named) ?? named;
  const parts = end < 0 ? [] : said.slice(0, end).toLowerCase().split('+');
  const held = parts.map(part => MODIFIERS.get(part.trim()));
  const using = ORDER.filter(modifier => held.includes(modifier));
  if (using.length !== parts.length) return refuse(`"${said}" may not be pressed.`);
  if (!using.includes('main') && ONE_LETTER.test(key)) refuse('A letter is not a key to press: use "type".');
  if (!ALLOWED.get(using.join('+'))?.includes(key)) refuse(`"${said}" may not be pressed. One key at a time, and only what stays in the program.`);
  return { with: using, key };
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
