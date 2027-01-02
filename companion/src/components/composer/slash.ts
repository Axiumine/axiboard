// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A command typed with the phone's keyboard in the chat's field, wherever in the text: the list over the field completes
// it, and what is picked takes its place.

export interface TypedSlash {
  /** Where its "/" is in the text. */
  at: number;
  /** The "/" and what follows it, up to the cursor. */
  typed: string;
}

/** The command that ends at the cursor, or null: inside a word a "/" is a path, a date or an address. */
export function slashBefore(text: string, cursor: number): TypedSlash | null {
  const before = text.slice(0, cursor);
  const typed = before.split(/\s/).at(-1) ?? '';
  return typed.startsWith('/') ? { at: before.length - typed.length, typed } : null;
}

/** `pick` in place of what was typed of it, a space after it, and where the cursor is then. */
export function putAtSlash(text: string, { at, typed }: TypedSlash, pick: string): { text: string; cursor: number } {
  const start = text.slice(0, at) + pick.trimEnd();
  const rest = text.slice(at + typed.length).replace(/^ /, '');
  return { text: `${start} ${rest}`, cursor: start.length + 1 };
}
