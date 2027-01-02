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
import { DEFAULT_INDENT, detectEol, detectIndentation, indentOf, leadingBlanks, leadingColumns } from '../../../shared/src/editor-text';
import type { IndentationSetting } from '../../../shared/src/editor-text';

const setEol = StateEffect.define<string>();
/** The kind the user picked in the status bar's menu, for the whole file. */
const chooseEol = StateEffect.define<string>();

/** The line break the editor's text is written with. */
const eolField = StateField.define<string>({
  create() {
    return '\n';
  },
  update(value, tr) {
    for (const e of effectsOf(tr)) if (e.is(setEol) || e.is(chooseEol)) return e.value;
    return value;
  },
});

/** Whether the user picked that kind since the text was last read: the save says so (src/main/text-line-ends.ts). */
const eolChosenField = StateField.define<boolean>({
  create() {
    return false;
  },
  update(value, tr) {
    for (const e of effectsOf(tr)) {
      if (e.is(chooseEol)) return true;
      if (e.is(setEol)) return false;
    }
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
    const insert = indentOf(cols, { insertSpaces, size });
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

export type { IndentationSetting };

export { DEFAULT_INDENT, detectIndentation, detectEol, setEol, chooseEol, eolField, eolChosenField, textOf, normalizeEol, indentCompartment, indentationConfig, currentIndentation, leadingColumns, convertIndentationChanges, indentGuides };
