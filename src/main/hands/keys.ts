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

const MODIFIERS: Readonly<Record<string, Modifier>> = { ctrl: 'main', control: 'main', cmd: 'main', command: 'main', '⌘': 'main', shift: 'shift', '⇧': 'shift', alt: 'alt', option: 'alt', opt: 'alt', '⌥': 'alt' };
const SAME: Readonly<Record<string, string>> = {
  return: 'enter', esc: 'escape', del: 'delete', pgup: 'pageup', pgdn: 'pagedown', spacebar: 'space', arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right',
};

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
export const COPIES: readonly string[] = ['c', 'x'];
export const isPaste = ({ with: held, key }: Keys): boolean => key === 'v' && held.includes('main');
export const isCopy = ({ with: held, key }: Keys): boolean => COPIES.includes(key) && held.includes('main');

const ONE_LETTER = /^.$/u;

/** One key, with those held under it: "ctrl+c". */
export function readKeys(said: string): Keys {
  const parts = said.toLowerCase().split('+').map(part => part.trim());
  const named = parts.pop() ?? '';
  const key = Object.hasOwn(SAME, named) ? SAME[named] ?? '' : named;
  const held = parts.map(part => (Object.hasOwn(MODIFIERS, part) ? MODIFIERS[part] : undefined));
  const using = ORDER.filter(modifier => held.includes(modifier));
  if (using.length !== parts.length) return refuse(`"${said}" may not be pressed.`);
  if (!using.includes('main') && ONE_LETTER.test(key)) refuse('A letter is not a key to press: use "type".');
  if (!ALLOWED.get(using.join('+'))?.includes(key)) refuse(`"${said}" may not be pressed. One key at a time, and only what stays in the program.`);
  return { with: using, key };
}

const NOT_LETTERS = /[\p{Cc}\p{Cs}\u2028\u2029]/u;

export function readText(text: string): string {
  if (!text) refuse('There is no text to type.');
  if (text.length > MOST_LETTERS) refuse(`Up to ${MOST_LETTERS} letters at a time.`);
  if (NOT_LETTERS.test(text)) refuse('A line end, a tab and the like are not letters: use "keys" for them.');
  return text;
}
