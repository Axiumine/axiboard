// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Markdown of a project's history (history.ts): tables, code in a line, a
// text that has headings of its own put under another, times where the user is,
// and paths as they are inside the project.
import path from 'node:path';

/** How much of a command is shown: its first line, cut. */
const LINE_MAX = 200;

/** A text in one line. */
export function oneLine(text: string, max = LINE_MAX): string {
  const [first = '', ...more] = text.trim().split('\n');
  const line = first.replace(/\s+/g, ' ').trim();
  if (line.length > max) return `${line.slice(0, max - 1)}…`;
  return more.length ? `${line} …` : line;
}

/** Code in a line, whatever backticks it has. */
export function code(text: string): string {
  const line = oneLine(text);
  if (!line) return '';
  const longest = Math.max(0, ...[...line.matchAll(/`+/g)].map(([ticks]) => ticks.length));
  const fence = '`'.repeat(longest + 1);
  return longest ? `${fence} ${line} ${fence}` : `${fence}${line}${fence}`;
}

/** A cell never ends the table it is in. */
const cell = (text: string): string => text.replace(/\|/g, String.raw`\|`);

/** A table; the columns after the first are numbers, on the right. */
export function table(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]): string => `| ${cells.map(cell).join(' | ')} |`;
  return [line(head), `|${head.map((_, i) => (i ? '---:' : '---')).join('|')}|`, ...rows.map(line)].join('\n');
}

/** A Markdown text under a heading of level `under`: its own headings go below it, and stay as they are inside code. */
export function demote(text: string, under: number): string {
  let isCode = false;
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*(?:```|~~~)/.test(line)) isCode = !isCode;
      const [, hashes = '', title = ''] = (isCode ? null : /^(#{1,6})(\s.*)$/.exec(line)) ?? [];
      return hashes ? `${'#'.repeat(Math.min(6, hashes.length + under))}${title}` : line;
    })
    .join('\n')
    .trim();
}

const two = (value: number): string => String(value).padStart(2, '0');

/** The hour of an ISO time where the user is. */
export function hourOf(at: string): string {
  const date = new Date(at);
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/**
 * Paths as they are inside the project: without the folder when it has only one,
 * and with its name when it has more. A path outside them stays whole.
 */
export function shortener(folders: readonly string[]): (text: string) => string {
  const known = [...folders].sort((a, b) => b.length - a.length);
  const nameOf = (folder: string): string => (known.length > 1 ? `${path.basename(folder)}/` : '');
  return (text) => known.reduce((short, folder) => short.replaceAll(folder + path.sep, nameOf(folder)), text);
}
