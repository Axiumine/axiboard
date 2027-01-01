// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A GitLab job log as lines: the colour codes (ESC [ … m) become styled spans, the other escape codes vanish, a
// carriage return overwrites what came before it on the line, and the section marks GitLab's runner writes
// (`section_start:<time>:<name>[collapsed=true]` … `section_end:<time>:<name>`) become headers a view can fold.
// The desktop and the terminal draw them. No DOM, no Node.

interface Style {
  color?: string | undefined;
  background?: string | undefined;
  bold?: boolean | undefined;
  dim?: boolean | undefined;
  italic?: boolean | undefined;
  underline?: boolean | undefined;
}

interface Span {
  text: string;
  style: Style;
}

interface LogLine {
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

/** The 16 colours of a terminal, as a dark page shows them, in the order of their codes. */
const BASIC = ['#3b3b4f', '#e0617a', '#59c46d', '#d9b45c', '#6f8be8', '#b07adf', '#5cc4c4', '#c8c8d8', '#6c6c80', '#ec8a9e', '#7fd98f', '#e8cb85', '#8fa7e8', '#c79bec', '#85dada', '#ffffff'];

const hex = (n: number): string => n.toString(16).padStart(2, '0');

/** The strength of one colour of the 6x6x6 cube. */
const level = (step: number): number => (step === 0 ? 0 : 55 + step * 40);

/** Colour number `n` of the 256-colour table: the 16, a 6x6x6 cube, then 24 greys. */
function xterm256(n: number): string | undefined {
  if (n < 0 || n > 255) return undefined;
  if (n < 16) return BASIC[n];
  if (n >= 232) return `#${hex(8 + (n - 232) * 10).repeat(3)}`;
  const i = n - 16;
  return `#${hex(level(Math.floor(i / 36)))}${hex(level(Math.floor(i / 6) % 6))}${hex(level(i % 6))}`;
}

/** The extended colour (38 or 48) whose codes `rest` starts with: 5 and a number of the table, or 2 and red, green, blue. */
function extended(rest: number[]): string | undefined {
  if (rest[0] === 5) {
    const [, n = -1] = rest.splice(0, 2);
    return xterm256(n);
  }
  if (rest[0] === 2) {
    const [, r = 0, g = 0, b = 0] = rest.splice(0, 4);
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  }
  return undefined;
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

/** The style after `code`, which may take the codes after it from `rest`. */
function step(style: Style, code: number, rest: number[]): Style {
  if (code === 0) return {};
  if (code === 38 || code === 48) {
    const color = extended(rest);
    return code === 38 ? { ...style, color } : { ...style, background: color };
  }
  const patch = SIMPLE[code] ?? basic(code);
  return patch ? { ...style, ...patch } : style;
}

/** A style with the codes of one SGR sequence applied. */
function applyCodes(start: Style, codes: number[]): Style {
  let style = start;
  const rest = [...codes];
  for (let code = rest.shift(); code !== undefined; code = rest.shift()) style = step(style, code, rest);
  return style;
}

const ESC = '\u001b';
const PARAMETERS = '0123456789;?';
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

interface Sequence {
  /** Where the text goes on after it. */
  end: number;
  /** The codes of a colour sequence, as they are written; null for any other. */
  codes: string | null;
}

/** The escape sequence that starts at `at`: ESC [ numbers letter, or else the escape character alone. */
function sequenceAt(text: string, at: number): Sequence {
  const alone = { end: at + 1, codes: null };
  if (text.charAt(at + 1) !== '[') return alone;
  let to = at + 2;
  while (to < text.length && PARAMETERS.includes(text.charAt(to))) to += 1;
  if (to >= text.length || !LETTERS.includes(text.charAt(to))) return alone;
  return { end: to + 1, codes: text.charAt(to) === 'm' ? text.slice(at + 2, to) : null };
}

/** The text of one line (no section marks, no carriage return) as styled spans. */
function spansOf(content: string): Span[] {
  const whole = content.endsWith('\r') ? content.slice(0, -1) : content;
  const text = whole.slice(whole.lastIndexOf('\r') + 1);
  const spans: Span[] = [];
  let style: Style = {};
  let last = 0;
  const push = (to: number): void => {
    if (to > last) spans.push({ text: text.slice(last, to), style });
  };
  for (let at = text.indexOf(ESC); at >= 0; at = text.indexOf(ESC, last)) {
    push(at);
    const { end, codes } = sequenceAt(text, at);
    last = end;
    if (codes !== null)
      style = applyCodes(
        style,
        codes.split(';').map((code) => Number(code || 0)),
      );
  }
  push(text.length);
  return spans;
}

type Part = { kind: 'text'; text: string } | { kind: 'start'; name: string; collapsed: boolean } | { kind: 'end'; name: string };

// A name and its options are short, and bounded: an options group that may run to the end of the line from every mark takes a
// time that grows with the square of a line a pipeline writes as it likes (up to 2 MB of it).
const MARK = /section_(start|end):\d+:([\w.-]{1,200})(\[[^\]\r\n]{0,200}]|)\r/g;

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
  const at = open.findLastIndex((index) => lines[index]?.header?.name === name);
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
  const text = spans.map((span) => span.text).join('');
  const { header } = row;
  if (!header) return text || row.ends.length === 0 ? { n, spans, text, header, inside: [...open] } : null;
  return { n, spans: text ? spans : [{ text: header.name, style: {} }], text: text || header.name, header, inside: [...open] };
}

/** The lines of a job log, with their spans and their sections. */
function parseLog(log: string): LogLine[] {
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

export { type Style, type Span, type LogLine, BASIC as ANSI_COLORS, xterm256, applyCodes, spansOf, parseLog };
