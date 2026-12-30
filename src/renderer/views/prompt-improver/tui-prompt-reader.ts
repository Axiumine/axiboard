// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// tui-prompt-reader.ts — reads the prompt being typed in a CLI's own input
// box, from the screen of its terminal, for the prompt improver
// (prompt-improver-view.js).
//
// The desktop has no text field of its own: what the user types stays in the
// CLI's TUI. This reads it back from the xterm buffer, one reader per CLI,
// and says whether the reading is sure (`confident`): only then may the
// improver clear the box and type the new prompt in its place.
//
// What each TUI shows (Claude Code 2.1.332, Codex 0.172.0, OpenCode 2.4.2):
//   - placeholders are faint (Claude, Codex: the dim attribute) or grey
//     (OpenCode: the colour of the "·" in its status row), and so is Claude's
//     ghost completion: faint text is never part of the prompt. Where Claude
//     has the focus it draws its cursor on the first letter of that text,
//     which is then inverse and not faint (seen in 2.1.358);
//   - Claude: the box sits between the last two rows of "─"; its first row
//     starts with "❯", the next ones are indented by two. A long prompt
//     scrolls inside the box ("─── ↑ 3 more ───"): only part of it is on
//     screen. A long paste shows as "[Pasted text #1 +20 lines]";
//   - Codex: the composer starts at the last bold "›" that is not inverse (an
//     inverse "›" is the selected item of a menu, such as "Update now"; since
//     0.177 it is only coloured, and the menu's numbers and its line about
//     Enter tell it),
//     continues indented by two, and ends at the last empty row before the
//     footer;
//   - OpenCode: the last box of "┃" rows closed by "╹▀▀▀"; one empty row
//     above and below the text, the agent and model in its last row.
//
// A row here is `{ chars, dim, bold, inverse, fg }`, one array entry per
// character on screen (rowsFromXterm builds them from a terminal). The
// prompt's lines are joined back where the TUI wrapped them for width.
import { present } from '../../../common/present';

/** A row of the screen: one entry per character, with its marks. */
export type Row = { chars: string[]; dim: boolean[]; bold: boolean[]; inverse: boolean[]; fg: (number | null)[] };
export type ReadResult = { text: string; confident: boolean; reason: string | null };
type RowStyle = { dim?: boolean; bold?: boolean; inverse?: boolean; fg?: number | null };
/** The parts of an xterm Terminal rowsFromXterm reads. */
type Cell = { getWidth(): number; getChars(): string; isDim(): number | boolean; isBold(): number | boolean; isInverse(): number | boolean; isFgDefault(): boolean; getFgColor(): number };
type Xterm = { rows: number; buffer?: { active?: { baseY: number; getLine(y: number): { length: number; getCell(x: number, cell?: unknown): Cell | undefined } | undefined; getNullCell?: () => unknown } } };

const RULE = '─';

/** The row of the screen at `y`, where the reader has found there is one. */
const rowAt = (rows: Row[], y: number): Row => present(rows[y], 'row of the screen');

function rowText(row: Row | undefined): string {
  return row ? row.chars.join('') : '';
}

/** Rows of the active buffer, the last `count` above the bottom of the screen. */
function rowsFromXterm(terminal: Partial<Xterm> | null | undefined, count = 60): Row[] {
  const buffer = terminal && terminal.buffer && terminal.buffer.active;
  if (!buffer) return [];
  const end = buffer.baseY + Number(terminal.rows);
  const start = Math.max(0, end - count);
  const rows: Row[] = [];
  const cell = buffer.getNullCell ? buffer.getNullCell() : undefined;
  for (let y = start; y < end; y++) {
    const line = buffer.getLine(y);
    const row: Row = { chars: [], dim: [], bold: [], inverse: [], fg: [] };
    if (line) {
      for (let x = 0; x < line.length; x++) {
        const c = line.getCell(x, cell);
        if (!c || c.getWidth() === 0) continue;
        row.chars.push(c.getChars() || ' ');
        row.dim.push(!!c.isDim());
        row.bold.push(!!c.isBold());
        row.inverse.push(!!c.isInverse());
        row.fg.push(c.isFgDefault() ? null : c.getFgColor());
      }
    }
    while (row.chars.length && row.chars[row.chars.length - 1] === ' ') {
      row.chars.pop();
      row.dim.pop();
      row.bold.pop();
      row.inverse.pop();
      row.fg.pop();
    }
    rows.push(row);
  }
  return rows;
}

/** A row from plain text with marks: tests and fixtures. `styles` maps an index to {dim, bold, inverse, fg}. */
function rowFromText(text: string, style: RowStyle | ((i: number, ch: string | undefined) => RowStyle | undefined) = {}): Row {
  const chars = Array.from(text);
  const marks = chars.map((ch, i) => (typeof style === 'function' ? style(i, ch) : style));
  return {
    chars,
    dim: marks.map((mark) => mark?.dim ?? false),
    bold: marks.map((mark) => mark?.bold ?? false),
    inverse: marks.map((mark) => mark?.inverse ?? false),
    fg: marks.map((mark) => mark?.fg ?? null),
  };
}

// The characters of `row` from `from`, without those `skip(i)` leaves out.
function textFrom(row: Row, from: number, skip: (i: number, row: Row) => boolean | null | undefined): string {
  const out = row.chars.filter((_, i) => i >= from && !skip(i, row)).join('');
  return out.replace(/\u00a0/g, ' ').replace(/\s+$/, '');
}

const firstNonSpace = (row: Row): number => row.chars.findIndex((c) => c !== ' ' && c !== '\u00a0');

// The last row with something on it: a TUI that has just started draws at
// the top, with empty rows under it.
function lastFilled(rows: Row[]): number {
  return rows.findLastIndex((row) => rowText(row).trim() !== '');
}

/**
 * The prompt's lines joined back: a line that ends where the next line's
 * first word would not have fitted was wrapped by the TUI, so the two are
 * one line with a space between; otherwise the user pressed Shift+Enter.
 */
function joinLines(lines: string[], width: number): string {
  const out: string[] = [];
  let above = '';
  for (const line of lines) {
    const prev = above;
    above = line;
    if (prev.length && line.length && width > 0) {
      const word = present(line.split(' ')[0], 'first word of the line');
      if (prev.length + 1 + word.length > width && prev.length > width * 0.5) {
        out.push(`${present(out.pop(), 'line it was wrapped from')} ${line}`);
        continue;
      }
    }
    out.push(line);
  }
  return out.join('\n');
}

function result(lines: string[], width: number, confident: boolean, reason: string | null): ReadResult {
  const text = joinLines(lines, width).replace(/^\n+|\s+$/g, '');
  return { text, confident: !!confident, reason: reason || null };
}

/** The letter of a grey text that is under Claude's cursor: what comes after it is faint, as the user's own words never are. */
function isUnderCursor(row: Row, at: number): boolean {
  const after = row.dim.filter((_, i) => i > at && row.chars[i] !== ' ');
  return row.inverse.at(at) === true && after.at(0) === true;
}

function readClaude(rows: Row[], cols: number): ReadResult | null {
  const rules: number[] = [];
  rows.forEach((row, i) => {
    const t = rowText(row);
    if ((t.match(new RegExp(RULE, 'g')) || []).length >= 10 && t.trim().startsWith(RULE)) rules.push(i);
  });
  if (rules.length < 2) return null;
  const bottom = present(rules.at(-1), 'rule under the box');
  const top = present(rules.at(-2), 'rule over the box');
  if (bottom - top < 2 || lastFilled(rows) - bottom > 12) return null;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- arrows and one-character tests: the arrow pattern's repetitions cannot match the same text
  const first = rowAt(rows, top + 1);
  const start = firstNonSpace(first);
  // Scrolled: the first rows (and the ❯) are above the box's top.
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- starts at an arrow, and its spaces, digits and word cannot match one another
  const partial = /[↑↓]\s*\d+\s*more/.test(rowText(rows[top])) || /[↑↓]\s*\d+\s*more/.test(rowText(rows[bottom]));
  const prompted = start >= 0 && /[❯>]/.test(present(first.chars[start], 'first mark of the box'));
  if (!prompted && !partial) return null;
  const lines: string[] = [];
  for (const [i, row] of rows.slice(top + 1, bottom).entries()) {
    const lead = i === 0 && prompted;
    let line = textFrom(row, lead ? start + 1 : 0, (at, its) => row.dim[at] || isUnderCursor(its, at));
    line = lead ? line.replace(/^ /, '') : line.replace(/^ {2}/, '');
    lines.push(line);
  }
  const res = result(lines, (cols || first.chars.length) - 2, !partial, partial ? 'Only part of a long prompt is on screen.' : null);
  if (/\[Pasted text #\d+/.test(res.text)) return { ...res, confident: false, reason: 'A pasted block shows only as a placeholder.' };
  return res;
}

/** The row of "›" is an item of a menu: numbered, with what Enter does said under the items. A list the user writes has no such line. */
function inCodexMenu(rows: Row[], at: number): boolean {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- both anchored at the start, and no repetition can match what follows it
  return /^› \d+\. /.test(rowText(rows[at])) && rows.slice(at + 1).some((row) => /^\s*(press )?enter\b/i.test(rowText(row)));
}

function readCodex(rows: Row[], cols: number): ReadResult | null {
  let at = -1;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rowAt(rows, i);
    if (firstNonSpace(row) === 0 && row.chars[0] === '›') {
      if (row.inverse[0] || inCodexMenu(rows, i)) return { text: '', confident: false, reason: 'Codex is showing a menu.' };
      at = i;
      break;
    }
  }
  if (at < 0 || lastFilled(rows) - at > 30) return null;
  // The composer ends at the last empty row before the footer (empty rows
  // below the footer, at the bottom of the screen, do not count).
  let last = rows.length - 1;
  while (last > at && !rowText(rows[last]).trim()) last--;
  let end = last + 1;
  for (let i = last; i > at; i--) {
    if (!rowText(rows[i]).trim()) {
      end = i;
      break;
    }
  }
  const lines: string[] = [];
  for (const [i, row] of rows.slice(at, end).entries()) {
    let line = textFrom(row, i === 0 ? 1 : 0, (x) => row.dim[x]);
    line = i === 0 ? line.replace(/^ /, '') : line.replace(/^ {2}/, '');
    lines.push(line);
  }
  return result(lines, (cols || rowAt(rows, at).chars.length) - 2, true, null);
}

function readOpencode(rows: Row[], cols: number): ReadResult | null {
  let bottom = -1;
  for (let i = rows.length - 1; i >= 0; i--) {
    const t = rowText(rows[i]).trim();
    if (t.startsWith('╹') && t.includes('▀')) {
      bottom = i;
      break;
    }
  }
  if (bottom < 1) return null;
  let top = bottom - 1;
  const bar = (row: Row): number => {
    const s = firstNonSpace(row);
    return s >= 0 && row.chars[s] === '┃' ? s : -1;
  };
  if (bar(rowAt(rows, top)) < 0) return null;
  while (top - 1 >= 0 && bar(rowAt(rows, top - 1)) >= 0) top--;
  const status = rowAt(rows, bottom - 1);
  // The grey of the status row's "·" is the placeholder's.
  let muted: number | null | undefined = null;
  const dot = status.chars.indexOf('·');
  if (dot >= 0) muted = status.fg[dot];
  const lines: string[] = [];
  for (const row of rows.slice(top, bottom - 1)) {
    const from = bar(row) + 1;
    let line = textFrom(row, from, (i) => row.dim[i] || (muted !== null && row.fg[i] === muted));
    line = line.replace(/^ {2}/, '');
    lines.push(line);
  }
  // One empty row of padding above and below the text.
  if (lines.length && !present(lines.at(0), 'first line').trim()) lines.shift();
  if (lines.length && !present(lines.at(-1), 'last line').trim()) lines.pop();
  const width = (cols || status.chars.length) - (bar(status) + 1) - 4;
  const res = result(lines, width, true, null);
  if (muted === null && /^Ask anything/.test(res.text)) return { text: '', confident: true, reason: null };
  return res;
}

const READERS: Record<string, (rows: Row[], cols: number) => ReadResult | null> = { claude: readClaude, codex: readCodex, opencode: readOpencode };

/**
 * The prompt in the input box of `cli`'s TUI: `{ text, confident, reason }`.
 * Not confident (and maybe empty) when the box was not found, shows only
 * part of the prompt, or is a menu.
 */
function readTuiPrompt(rows: Row[], cli: string, options: { cols?: number | undefined } = {}): ReadResult {
  const read = READERS[cli];
  if (!read || !Array.isArray(rows) || !rows.length) return { text: '', confident: false, reason: 'The input box was not found.' };
  let res: ReadResult | null = null;
  try {
    res = read(rows, options.cols || 0);
  } catch {
    res = null;
  }
  return res || { text: '', confident: false, reason: 'The input box was not found.' };
}

// Ctrl+E (end of the line, where the cursor stands after typing), then one
// Backspace per character and a few more: Backspace in an empty box does
// nothing in all three. One write: the TUIs take it as keys, not a paste.
function clearKeys(text: string): string {
  return `\x05${'\x7f'.repeat(Array.from(String(text || '')).length + 4)}`;
}

// The prompt as keys: its lines joined by Shift+Enter (CSI u), so the TUI
// shows all of it, editable, and nothing is sent. Control characters out.
function typeKeys(text: string): string {
  const clean = String(text || '')
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex -- control characters are what it takes out
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
    .replace(/\t/g, '  ');
  return clean.split('\n').join('\x1b[13;2u');
}

export type { Xterm };
export { readTuiPrompt, rowsFromXterm, rowFromText, rowText, joinLines, clearKeys, typeKeys };
