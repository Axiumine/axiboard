// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a file is indented and how its lines end, as found in its text, and
// the indentation guides.
//
// The editor keeps its lines split on any line break (CodeMirror's default)
// and remembers the file's own: the text it gives back (textOf) has the
// file's CRLF when the file had them, so a Windows file is not saved as LF.
import { EditorState, StateField, StateEffect, Compartment } from '@codemirror/state';
import type { Range } from '@codemirror/state';
import { EditorView, ViewPlugin, Decoration } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import { indentUnit, getIndentUnit } from '@codemirror/language';
import { effectsOf } from './effects';
import { present } from '../../common/present';
import { textOr } from '../../common/unknown-values';

/** How an editor indents: with spaces or a tab, and `size` columns to a step. */
interface IndentationSetting {
  insertSpaces: boolean;
  size: number;
}

/** What detectIndentation finds: `detected` is false when the text gave no clue. */
interface DetectedIndentation extends IndentationSetting {
  detected: boolean;
}

const DEFAULT_INDENT: IndentationSetting = { insertSpaces: true, size: 2 };
const SCAN_LINES = 10000;

/** How the lines with text are indented: how many start with a tab, how many with spaces, and the steps between them. */
function countIndents(lines: string[]): { tabs: number; spaces: number; steps: Map<number, number> } {
  let tabs = 0;
  let spaces = 0;
  const steps = new Map<number, number>();
  let previous = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const lead = present(/^[ \t]*/.exec(line), 'indent')[0];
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
  const { tabs, spaces, steps } = countIndents(textOr(text).split(/\r\n|\r|\n/, SCAN_LINES));
  if (!tabs && !spaces) return { ...DEFAULT_INDENT, detected: false };
  if (tabs > spaces) return { insertSpaces: false, size: 4, detected: true };
  return { insertSpaces: true, size: commonStep(steps), detected: true };
}

/** The line break of `text`: CRLF when most of its breaks are, LF otherwise (and for a single line). */
function detectEol(text?: string | null): string {
  const source = textOr(text);
  const crlf = (source.match(/\r\n/g) || []).length;
  if (!crlf) return '\n';
  const lf = source.split('\n').length - 1 - crlf;
  return crlf >= lf ? '\r\n' : '\n';
}

const setEol = StateEffect.define<string>();

/** The line break the editor's text is written with. */
const eolField = StateField.define<string>({
  create() {
    return '\n';
  },
  update(value, tr) {
    for (const e of effectsOf(tr)) if (e.is(setEol)) return e.value;
    return value;
  },
});

/** The editor's text with the file's line breaks. */
function textOf(state: EditorState): string {
  return state.doc.sliceString(0, state.doc.length, state.field(eolField, false) || '\n');
}

/** `text` with every line break as `eol`: what the editor gives back for it. */
function normalizeEol(text: string | null | undefined, eol: string): string {
  const sent: unknown = text ?? '';
  return String(sent).replace(/\r\n|\r|\n/g, eol);
}

// ── Indentation in use ──────────────────────────────────────────────

const indentCompartment = new Compartment();

/** The extensions for indenting with spaces or tabs of `size` columns. */
function indentationConfig({ insertSpaces, size }: IndentationSetting) {
  return [indentUnit.of(insertSpaces ? ' '.repeat(size) : '\t'), EditorState.tabSize.of(size)];
}

/** How the editor indents now: { insertSpaces, size }. */
function currentIndentation(state: EditorState): IndentationSetting {
  const unit = state.facet(indentUnit);
  return unit.includes('\t') ? { insertSpaces: false, size: state.tabSize } : { insertSpaces: true, size: getIndentUnit(state) };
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

/** The spaces and tabs `text` starts with. */
function leadingBlanks(text: string): string {
  let end = 0;
  while (text[end] === ' ' || text[end] === '\t') end++;
  return text.slice(0, end);
}

/**
 * The changes that write every line's indentation with tabs, or with spaces,
 * of `size` columns (VS Code's Convert Indentation).
 */
function convertIndentationChanges(state: EditorState, { insertSpaces, size }: IndentationSetting) {
  const changes: { from: number; to: number; insert: string }[] = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const lead = leadingBlanks(line.text);
    if (!lead) continue;
    const cols = leadingColumns(lead, state.tabSize);
    const insert = insertSpaces ? ' '.repeat(cols) : '\t'.repeat(Math.floor(cols / size)) + ' '.repeat(cols % size);
    if (insert !== lead) changes.push({ from: line.from, to: line.from + lead.length, insert });
  }
  return changes;
}

// ── Indentation guides ──────────────────────────────────────────────
// A thin line at each step of a line's indentation, drawn by the line's
// ::before (no extra elements). A blank line takes the smaller of the
// indentation around it, so a guide runs through the blank lines of a block.

const GUIDE_LOOKAROUND = 100;

function lineLevels(state: EditorState, number: number, unitCols: number): number {
  const text = state.doc.line(number).text;
  if (text.trim()) return Math.floor(leadingColumns(text, state.tabSize) / unitCols);
  const around = (direction: number): number => {
    for (let n = number + direction, i = 0; n >= 1 && n <= state.doc.lines && i < GUIDE_LOOKAROUND; n += direction, i++) {
      const other = state.doc.line(n).text;
      if (other.trim()) return Math.floor(leadingColumns(other, state.tabSize) / unitCols);
    }
    return 0;
  };
  return Math.min(around(-1), around(1));
}

const guideMarks = new Map<string, Decoration>(); // "levels/unit" → its line decoration

function guideMark(levels: number, unitCols: number): Decoration {
  const key = `${levels}/${unitCols}`;
  if (!guideMarks.has(key)) {
    guideMarks.set(
      key,
      Decoration.line({
        class: 'cm-indent-guides',
        attributes: { style: `--cm-indent-levels: ${levels}; --cm-indent-unit: ${unitCols}` },
      }),
    );
  }
  return present(guideMarks.get(key), 'guide mark');
}

const indentGuidesPlugin = ViewPlugin.fromClass(
  class {
    declare decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged || update.startState.facet(indentUnit) !== update.state.facet(indentUnit) || update.startState.tabSize !== update.state.tabSize) {
        this.decorations = this.build(update.view);
      }
    }
    build(view: EditorView): DecorationSet {
      const { state } = view;
      const unitCols = Math.max(1, getIndentUnit(state));
      const marks: Range<Decoration>[] = [];
      let lastLine = 0;
      for (const { from, to } of view.visibleRanges) {
        for (let pos = from; pos <= to;) {
          const line = state.doc.lineAt(pos);
          if (line.number > lastLine) {
            const levels = lineLevels(state, line.number, unitCols);
            if (levels > 0) marks.push(guideMark(levels, unitCols).range(line.from));
            lastLine = line.number;
          }
          pos = line.to + 1;
        }
      }
      return Decoration.set(marks);
    }
  },
  { decorations: (v) => v.decorations },
);

const indentGuidesTheme = EditorView.theme({
  '.cm-line.cm-indent-guides': { position: 'relative' },
  '.cm-line.cm-indent-guides::before': {
    content: '""',
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '6px',
    width: 'calc(var(--cm-indent-levels) * var(--cm-indent-unit) * 1ch)',
    backgroundImage: 'repeating-linear-gradient(to right, var(--cm-indent-guide, rgba(255, 255, 255, 0.09)) 0 1px, transparent 1px calc(var(--cm-indent-unit) * 1ch))',
    pointerEvents: 'none',
  },
});

const indentGuides = [indentGuidesPlugin, indentGuidesTheme];

export type { IndentationSetting, DetectedIndentation };

export { DEFAULT_INDENT, detectIndentation, detectEol, setEol, eolField, textOf, normalizeEol, indentCompartment, indentationConfig, currentIndentation, leadingColumns, convertIndentationChanges, indentGuides };
