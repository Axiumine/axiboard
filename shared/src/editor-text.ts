// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rules of the editor's text, the same on the desktop and in the terminal: how a file is indented and how its lines
// end, the blanks at the ends of a line, Title Case, and how soon unsaved text is kept as a draft. No DOM, no Node.

/** How an editor indents: with spaces or a tab, and `size` columns to a step. */
interface IndentationSetting {
  insertSpaces: boolean;
  size: number;
}

/** What detectIndentation finds: `detected` is false when the text gave no clue. */
interface DetectedIndentation extends IndentationSetting {
  detected: boolean;
}

/** After an edit the draft is written once the typing stops this long, and at the latest this long after it began. */
const DRAFT_DELAY_MS = 300;
const DRAFT_MAX_WAIT_MS = 2000;

const DEFAULT_INDENT: IndentationSetting = { insertSpaces: true, size: 2 };
const SCAN_LINES = 10000;

/** The spaces and tabs `text` starts with. */
function leadingBlanks(text: string): string {
  let end = 0;
  while (text[end] === ' ' || text[end] === '\t') end++;
  return text.slice(0, end);
}

/** The columns of a line's leading spaces and tabs. */
function leadingColumns(text: string, tabSize: number): number {
  let cols = 0;
  for (const ch of text) {
    if (ch === ' ') cols++;
    else if (ch === '\t') cols += tabSize - (cols % tabSize);
    else break;
  }
  return cols;
}

/** `cols` columns of indentation written with spaces, or with tabs of `size` columns and the spaces left over. */
function indentOf(cols: number, { insertSpaces, size }: IndentationSetting): string {
  return insertSpaces ? ' '.repeat(cols) : '\t'.repeat(Math.floor(cols / size)) + ' '.repeat(cols % size);
}

/** How the lines with text are indented: how many start with a tab, how many with spaces, and the steps between them. */
function countIndents(lines: readonly string[]): { tabs: number; spaces: number; steps: Map<number, number> } {
  let tabs = 0;
  let spaces = 0;
  const steps = new Map<number, number>();
  let previous = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const lead = leadingBlanks(line);
    if (lead.startsWith('\t')) tabs++;
    else if (lead.length > 0) spaces++;
    if (!lead.includes('\t')) {
      const step = Math.abs(lead.length - previous);
      if (step >= 2 && step <= 8) steps.set(step, (steps.get(step) || 0) + 1);
      previous = lead.length;
    }
  }
  return { tabs, spaces, steps };
}

/** The step that comes most often; of two that come as often, the smaller (2, then 4, then 8). */
function commonStep(steps: Map<number, number>): number {
  let size = DEFAULT_INDENT.size;
  let best = 0;
  for (const [step, count] of [...steps].sort((a, b) => a[0] - b[0])) {
    if (count > best) {
      best = count;
      size = step;
    }
  }
  return size;
}

/**
 * How `text` is indented, as VS Code guesses it: tabs when more lines start
 * with a tab than with spaces; otherwise the step between the indentation of
 * consecutive lines that comes most often (2, 4, 8 …). `detected` is false
 * when no line is indented (the default then).
 */
function detectIndentation(text?: string | null): DetectedIndentation {
  const source = typeof text === 'string' ? text : '';
  const { tabs, spaces, steps } = countIndents(source.split(/\r\n|\r|\n/, SCAN_LINES));
  if (!tabs && !spaces) return { ...DEFAULT_INDENT, detected: false };
  if (tabs > spaces) return { insertSpaces: false, size: 4, detected: true };
  return { insertSpaces: true, size: commonStep(steps), detected: true };
}

/** The line break of `text`: CRLF when most of its breaks are, LF otherwise (and for a single line). */
function detectEol(text?: string | null): string {
  const source = typeof text === 'string' ? text : '';
  const crlf = (source.match(/\r\n/g) || []).length;
  if (!crlf) return '\n';
  const lf = source.split('\n').length - 1 - crlf;
  return crlf >= lf ? '\r\n' : '\n';
}

/** Whether a text has more than one kind of line end. */
function isMixedEol(text?: string | null): boolean {
  return new Set((text ?? '').match(/\r\n|\r|\n/g)).size > 1;
}

/** `line` without the spaces and tabs at its end. */
function withoutEndBlanks(line: string): string {
  let end = line.length;
  while (line[end - 1] === ' ' || line[end - 1] === '\t') end--;
  return line.slice(0, end);
}

/** The first letter of every word upper case, the rest left as it is (as VS Code's Title Case). */
function titleCase(text: string): string {
  return text.replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_: string, before: string, letter: string) => before + letter.toLocaleUpperCase());
}

export type { IndentationSetting, DetectedIndentation };
export { DRAFT_DELAY_MS, DRAFT_MAX_WAIT_MS, DEFAULT_INDENT, leadingBlanks, leadingColumns, indentOf, detectIndentation, detectEol, isMixedEol, withoutEndBlanks, titleCase };
