// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the words of a question show what an agent wrote: nothing in them may
// look like Axiboard's own words, or hide a part of what would run.

// Control and format characters (bidirectional marks too), and the line and paragraph separators.
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const LONGEST_NAME = 200;

const written = (char: string): string => `\\u{${char.codePointAt(0)?.toString(16)}}`;

/** A text as it is, on its lines; a character that would not be seen is written out. */
export const visible = (value: string): string => value.replace(HIDDEN, char => (char === '\n' || char === '\t' ? char : written(char)));

/** A name an agent may have written: between quotes, on one line. */
export function quoted(name: string): string {
  const line = name.replace(/\s+/g, ' ').replace(HIDDEN, written).replaceAll('"', '\\"');
  const short = line.length > LONGEST_NAME ? `${line.slice(0, LONGEST_NAME)}…` : line;
  return `"${short}"`;
}

/** A program's argument as it goes in a line: between quotes unless it is a plain word. */
export const argument = (value: string): string => (/^[\w@%+=:,./-]+$/.test(value) ? value : visible(JSON.stringify(value)));
