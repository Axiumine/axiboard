// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "/" of the keyboard in the chat's field of a phone: it opens the commands as the button does, and what is picked
// takes its place, wherever in the text it was typed.

/** Where a "/" was just typed at the start of a word, or null: inside one it is a path, a date or an address. */
export function slashTyped(before: string, after: string): number | null {
  if (after.length !== before.length + 1) return null;
  let at = 0;
  while (at < before.length && before[at] === after[at]) at++;
  const isOne = after[at] === '/' && before.slice(at) === after.slice(at + 1);
  return isOne && (at === 0 || /\s/.test(after.charAt(at - 1))) ? at : null;
}

/** `pick` in place of the "/" at `at`, a space after it, and where the cursor is then. */
export function putAtSlash(text: string, at: number, pick: string): { text: string; cursor: number } {
  const start = text.slice(0, at) + pick.trimEnd();
  const rest = text.slice(at + 1).replace(/^ /, '');
  return { text: `${start} ${rest}`, cursor: start.length + 1 };
}

/** The text without the "/" that opened the commands, once one was run. */
export const withoutSlash = (text: string, at: number): string => (text[at] === '/' ? text.slice(0, at) + text.slice(at + 1) : text);
