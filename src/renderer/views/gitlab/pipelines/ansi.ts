// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ansi.ts — a GitLab job log as lines: the colour codes (ESC [ … m) become styled spans, the other escape codes
// vanish, a carriage return overwrites what came before it on the line, and the section marks GitLab's runner writes
// (`section_start:<time>:<name>[collapsed=true]` … `section_end:<time>:<name>`) become headers a view can fold.

/* eslint-disable sonarjs/no-redundant-optional -- under exactOptionalPropertyTypes (npm run typecheck:strict) a reset assigns undefined, which the type must allow in words */
export interface Style {
  color?: string | undefined;
  background?: string | undefined;
  bold?: boolean | undefined;
  dim?: boolean | undefined;
  italic?: boolean | undefined;
  underline?: boolean | undefined;
}
/* eslint-enable sonarjs/no-redundant-optional */

export interface Span {
  text: string;
  style: Style;
}

export interface LogLine {
  /** The line's number, from 1. */
  n: number;
  spans: Span[];
  /** What the line says, without colour. */
  text: string;
  /** The section this line opens, if it is a header. */
  header: { name: string; collapsed: boolean } | null;
  /** The headers (their index in the list) of the sections the line is in, the outer one first. */
  inside: number[];
}

/** The 16 colours of a terminal, as a dark page shows them. */
const BASIC = ['#3b3b4f', '#e0617a', '#59c46d', '#d9b45c', '#6f8be8', '#b07adf', '#5cc4c4', '#c8c8d8', '#6c6c80', '#ec8a9e', '#7fd98f', '#e8cb85', '#8fa7e8', '#c79bec', '#85dada', '#ffffff'];

const hex = (n: number): string => n.toString(16).padStart(2, '0');

/** The strength of one colour of the 6x6x6 cube. */
const level = (step: number): number => [0, 95, 135, 175, 215, 255].at(step) ?? 0;

/** Colour number `n` of the 256-colour table: the 16, a 6x6x6 cube, then 24 greys. */
export function xterm256(n: number): string | undefined {
  if (n < 0 || n > 255) return undefined;
  if (n < 16) return BASIC[n];
  if (n >= 232) return `#${hex(8 + (n - 232) * 10).repeat(3)}`;
  const i = n - 16;
  return `#${hex(level(Math.floor(i / 36)))}${hex(level(Math.floor(i / 6) % 6))}${hex(level(i % 6))}`;
}

/** The extended colour (38 or 48) that `codes` start at `at`: its colour and how many codes it took. */
function extended(codes: number[], at: number): { color: string | undefined; used: number } {
  if (codes[at + 1] === 5) return { color: xterm256(codes.at(at + 2) ?? -1), used: 3 };
  if (codes[at + 1] === 2) return { color: `#${hex(codes.at(at + 2) ?? 0)}${hex(codes.at(at + 3) ?? 0)}${hex(codes.at(at + 4) ?? 0)}`, used: 5 };
  return { color: undefined, used: 1 };
}

const SIMPLE: Record<number, Partial<Style> | undefined> = {
  1: { bold: true },
  2: { dim: true },
  3: { italic: true },
  4: { underline: true },
  22: { bold: false, dim: false },
  23: { italic: false },
  24: { underline: false },
  39: { color: undefined },
  49: { background: undefined },
};

/** The colour a code of 30 to 37, 40 to 47, 90 to 97 or 100 to 107 sets. */
function basic(code: number): Partial<Style> | undefined {
  if (code >= 30 && code <= 37) return { color: BASIC[code - 30] };
  if (code >= 90 && code <= 97) return { color: BASIC[code - 82] };
  if (code >= 40 && code <= 47) return { background: BASIC[code - 40] };
  if (code >= 100 && code <= 107) return { background: BASIC[code - 92] };
  return undefined;
}

/** The style after the code at `at`, and where the next code is. */
function step(style: Style, codes: number[], at: number): { style: Style; next: number } {
  const code = codes.at(at) ?? 0;
  if (code === 0) return { style: {}, next: at + 1 };
  if (code === 38 || code === 48) {
    const { color, used } = extended(codes, at);
    return { style: code === 38 ? { ...style, color } : { ...style, background: color }, next: at + used };
  }
  const patch = SIMPLE[code] ?? basic(code);
  return { style: patch ? { ...style, ...patch } : style, next: at + 1 };
}

/** A style with the codes of one SGR sequence applied. */
export function applyCodes(start: Style, codes: number[]): Style {
  let style = start;
  let at = 0;
  while (at < codes.length) {
    const done = step(style, codes, at);
    style = done.style;
    at = done.next;
  }
  return style;
}

// eslint-disable-next-line no-control-regex, sonarjs/no-control-regex -- the escape character that starts every colour and cursor code
const ESCAPE = /\x1b\[([0-9;?]*)([A-Za-z])|\x1b/g;

/** The text of one line (no section marks, no carriage return) as styled spans. */
export function spansOf(content: string): Span[] {
  const whole = content.endsWith('\r') ? content.slice(0, -1) : content;
  const text = whole.slice(whole.lastIndexOf('\r') + 1);
  const spans: Span[] = [];
  let style: Style = {};
  let last = 0;
  const push = (to: number): void => {
    if (to > last) spans.push({ text: text.slice(last, to), style });
  };
  for (const m of text.matchAll(ESCAPE)) {
    push(m.index);
    last = m.index + m[0].length;
    if (m[2] === 'm') style = applyCodes(style, (m[1] || '').split(';').map(code => Number(code || 0)));
  }
  push(text.length);
  return spans;
}

type Part = { kind: 'text'; text: string } | { kind: 'start'; name: string; collapsed: boolean } | { kind: 'end'; name: string };

const MARK = /section_(start|end):\d+:([\w.-]+)(\[[^\]]*\]|)\r/g;

/** A line cut at its section marks. */
function partsOf(row: string): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const m of row.matchAll(MARK)) {
    if (m.index > last) parts.push({ kind: 'text', text: row.slice(last, m.index) });
    const [, kind, name = '', options = ''] = m;
    parts.push(kind === 'start' ? { kind: 'start', name, collapsed: /[[,]collapsed=true[\],]/.test(options) } : { kind: 'end', name });
    last = m.index + m[0].length;
  }
  if (last < row.length) parts.push({ kind: 'text', text: row.slice(last) });
  return parts;
}

/** The open sections with `name` closed, and the ones inside it. */
function closed(open: number[], lines: LogLine[], name: string): number[] {
  const at = open.findLastIndex(index => lines[index]?.header?.name === name);
  return at < 0 ? open : open.slice(0, at);
}

interface Row {
  header: LogLine['header'];
  content: string;
  /** The sections the line closes, by name. */
  ends: string[];
}

/** What a raw line says: the section it opens, what it closes, and the rest. */
function rowOf(raw: string): Row {
  const row: Row = { header: null, content: '', ends: [] };
  for (const part of partsOf(raw)) {
    if (part.kind === 'end') row.ends.push(part.name);
    else if (part.kind === 'start') row.header = { name: part.name, collapsed: part.collapsed };
    else row.content += part.text;
  }
  return row;
}

/** The line a row makes, or null for a row that only closes sections. */
function lineOf(row: Row, n: number, open: number[]): LogLine | null {
  const spans = spansOf(row.content);
  const text = spans.map(span => span.text).join('');
  const { header } = row;
  if (!header) return text || row.ends.length === 0 ? { n, spans, text, header, inside: [...open] } : null;
  return { n, spans: text ? spans : [{ text: header.name, style: {} }], text: text || header.name, header, inside: [...open] };
}

/** The lines of a job log, with their spans and their sections. */
export function parseLog(log: string): LogLine[] {
  const lines: LogLine[] = [];
  let open: number[] = [];
  for (const raw of log.replace(/\n$/, '').split('\n')) {
    const row = rowOf(raw);
    for (const name of row.ends) open = closed(open, lines, name);
    const line = lineOf(row, lines.length + 1, open);
    if (!line) continue;
    lines.push(line);
    if (line.header) open.push(lines.length - 1);
  }
  return lines;
}
