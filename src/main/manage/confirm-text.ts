// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the words of a question show what an agent wrote: nothing in them may
// look like Axiboard's own words, or hide a part of what would run.

// Control and format characters (bidirectional marks too), the line and paragraph separators, and those that are drawn as nothing: every one
// a font may leave out (the Hangul fillers, the variation selectors) and the empty Braille pattern. U+FE0F stays: it is in half of the emoji.
const HIDDEN = /(?!\uFE0F)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu;
const LONGEST_NAME = 200;
// Runs of empty lines, or of spaces, long enough to push what follows out of sight.
const SPACES = /[^\S\n]{40,}/g;

const written = (char: string): string => `\\u{${char.codePointAt(0)?.toString(16)}}`;

/** Each run of three empty lines or more written as one line that counts them. */
function withoutGaps(value: string): string {
  const lines: string[] = [];
  let gap: string[] = [];
  const close = (): void => {
    lines.push(...(gap.length < 3 ? gap : [`[${gap.length} blank lines]`]));
    gap = [];
  };
  for (const line of value.split('\n')) {
    if (!line.trim()) {
      gap.push(line);
      continue;
    }
    close();
    lines.push(line);
  }
  close();
  return lines.join('\n');
}

/** A text on its lines; a character that would not be seen is written out, and a long blank run is counted. */
export const visible = (value: string): string => withoutGaps(value.replace(HIDDEN, char => (char === '\n' || char === '\t' ? char : written(char))))
  .replace(SPACES, run => `[${run.length} spaces]`);

const onOneLine = (name: string): string => name.replace(/\s+/g, ' ').replace(HIDDEN, written);

/** Where a name is one of a list: as much of it as is read at a glance. */
const GLANCE = 80;
/** A name an agent may have written, for a page that sets it apart from the app's words by itself. */
export function shortName(name: string): string {
  const line = onOneLine(name).trim();
  // Not in the middle of an emoji.
  return line.length > GLANCE ? `${line.slice(0, GLANCE).replace(/[\uD800-\uDBFF]$/, '')}…` : line;
}

/** Whatever opens or closes a quote, straight or curly. */
const QUOTES = /["\u201C-\u201F\u00AB\u00BB\u2039\u203A\u275D\u275E\u300C-\u300F\u301D-\u301F\uFF02]/g;
const [MOST_START, MOST_END] = [80, 60];
/**
 * A name an agent may have written, for a page that puts it between quotes of its own: none in it ends them, and nothing
 * in it is unseen. Of a long one both ends are there, with how much is left out between them.
 */
export function inQuotes(name: string): string {
  const line = onOneLine(name).replace(QUOTES, '\'').trim();
  const left = line.length - MOST_START - MOST_END;
  if (left <= 0) return line;
  // Not in the middle of an emoji.
  const start = line.slice(0, MOST_START).replace(/[\uD800-\uDBFF]$/, '');
  const end = line.slice(-MOST_END).replace(/^[\uDC00-\uDFFF]/, '');
  return `${start} [… ${left} more letters …] ${end}`;
}

/** A name an agent may have written: between quotes, on one line. */
export function quoted(name: string): string {
  const line = onOneLine(name).replaceAll('"', '\\"');
  const short = line.length > LONGEST_NAME ? `${line.slice(0, LONGEST_NAME)}…` : line;
  return `"${short}"`;
}

/** A program's argument as it goes in a line: between quotes unless it is a plain word. */
export const argument = (value: string): string => (/^[\w@%+=:,./-]+$/.test(value) ? value : visible(JSON.stringify(value)));
