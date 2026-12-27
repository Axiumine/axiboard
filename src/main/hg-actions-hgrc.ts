// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-hgrc.ts — change one value of an hgrc file, keeping the rest as the user wrote it. The lines are
// read as Mercurial reads them: an indented line continues the value above it.

/** A `key = value` of a section, with the lines it takes: [start, end). */
interface Item {
  section: string;
  key: string;
  value: string;
  start: number;
  end: number;
}

interface Scan {
  items: Item[];
  /** For each section, the line after its last one: where a new value goes. */
  ends: Map<string, number>;
}

const SECTION_RE = /^\[([^[]+)]/;
const ITEM_RE = /^([^=\s][^=]*)=(.*)/;
const CONTINUATION_RE = /^\s+\S/;
const COMMENT_RE = /^[;#]/;

/** The value a `key = value` line opens, or null. */
function itemAt(line: string, section: string, at: number): Item | null {
  const found = ITEM_RE.exec(line);
  if (!found) return null;
  const [, key = '', value = ''] = found;
  return { section, key: key.trim(), value: value.trim(), start: at, end: at + 1 };
}

function scan(lines: readonly string[]): Scan {
  const items: Item[] = [];
  const ends = new Map<string, number>();
  let section = '';
  let open: Item | null = null;
  lines.forEach((line, at) => {
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
    if (open && COMMENT_RE.test(line)) return;
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
    if (open && CONTINUATION_RE.test(line)) {
      open.value += `\n${line.trim()}`;
      open.end = at + 1;
      ends.set(section, at + 1);
      return;
    }
    open = null;
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
    if (COMMENT_RE.test(line) || !line.trim()) return;
    section = SECTION_RE.exec(line)?.[1] ?? section;
    ends.set(section, at + 1);
    open = itemAt(line, section, at);
    if (open) items.push(open);
  });
  return { items, ends };
}

interface Text {
  lines: string[];
  eol: string;
}

function split(text: string): Text {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return { lines, eol: text.includes('\r\n') ? '\r\n' : '\n' };
}

const join = ({ lines, eol }: Text): string => (lines.length ? lines.join(eol) + eol : '');

/** The key itself, or one of a path's sub-options (name:pushurl). */
const named = (item: Item, section: string, key: string): boolean => item.section === section && (item.key === key || item.key.startsWith(`${key}:`));

function without(lines: readonly string[], items: readonly Item[]): string[] {
  return lines.filter((_, at) => !items.some((item) => at >= item.start && at < item.end));
}

/** The value of `key` in `section`, or null. The last one wins. */
export function hgrcValue(text: string, section: string, key: string): string | null {
  const found = scan(split(text).lines).items.filter((item) => item.section === section && item.key === key);
  return found.at(-1)?.value ?? null;
}

/** `text` with `key` of `section` set to `value`; null takes it out. */
export function setHgrcValue(text: string, section: string, key: string, value: string | null): string {
  const file = split(text);
  const old = scan(file.lines).items.filter((item) => item.section === section && item.key === key);
  const lines = without(file.lines, old);
  if (value === null) return join({ ...file, lines });
  const line = `${key} = ${value}`;
  const end = scan(lines).ends.get(section);
  if (end === undefined) lines.push(`[${section}]`, line);
  else lines.splice(end, 0, line);
  return join({ ...file, lines });
}

/** `text` with a key of `section`, and its sub-options, renamed. */
export function renameHgrcKey(text: string, section: string, from: string, to: string): string {
  const file = split(text);
  const starts = new Set(
    scan(file.lines)
      .items.filter((found) => named(found, section, from))
      .map((item) => item.start),
  );
  return join({ ...file, lines: file.lines.map((line, at) => (starts.has(at) ? `${to}${line.slice(from.length)}` : line)) });
}

/** `text` without a key of `section` and its sub-options. */
export function removeHgrcKey(text: string, section: string, key: string): string {
  const file = split(text);
  const old = scan(file.lines).items.filter((item) => named(item, section, key));
  return join({ ...file, lines: without(file.lines, old) });
}
