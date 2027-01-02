// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop's editor does with lines, folds and the indentation, and the preferences that change how a file is drawn
// (whitespace, sticky scroll, the minimap, Vim): asked by the app, as this page has no menus of its own.
//   tools({ line, column, selected, insertSpaces, size, language, vim })   after every change of these
import { toggleBlockComment, toggleComment } from '@codemirror/commands';
import { codeFolding, foldAll, foldGutter, foldKeymap, unfoldAll } from '@codemirror/language';
import { Compartment, countColumn, type EditorState, type Extension } from '@codemirror/state';
import { EditorView, highlightTrailingWhitespace, highlightWhitespace, keymap } from '@codemirror/view';
import { convertIndentationChanges, currentIndentation, detectIndentation, indentationConfig, indentCompartment, type IndentationSetting } from 'desktop-editor/indentation';
import { minimap } from 'desktop-editor/minimap';
import { stickyScroll } from 'desktop-editor/sticky-scroll';
import { deleteDuplicateLines, joinLines, lowerCase, sortLinesAscending, sortLinesDescending, toTitleCase, trimTrailingWhitespace, upperCase } from 'desktop-editor/text-commands';

import { languageNameField } from './desktop/languages';
import { vimField, vimMode } from './vim';

/** The preferences of an editor, as the computer's settings name them (shared settings-model, EDITOR_PREFS). */
export interface EditorPrefs {
  whitespace: boolean;
  stickyScroll: boolean;
  minimap: boolean;
  vim: boolean;
}

/** What changes the text: nothing in a file that is only read. */
const EDITS: Record<string, (view: EditorView) => boolean> = {
  sortAscending: sortLinesAscending,
  sortDescending: sortLinesDescending,
  deleteDuplicates: deleteDuplicateLines,
  joinLines,
  trimBlanks: trimTrailingWhitespace,
  upperCase,
  lowerCase,
  titleCase: toTitleCase,
  lineComment: toggleComment,
  blockComment: toggleBlockComment,
};
const FOLDS: Record<string, (view: EditorView) => boolean> = { foldAll, unfoldAll };

export function runTool(view: EditorView, name: string): void {
  const edit = Object.hasOwn(EDITS, name) && !view.state.readOnly ? EDITS[name] : null;
  const run = edit ?? (Object.hasOwn(FOLDS, name) ? FOLDS[name] : null);
  if (!run) return;
  run(view);
  if (edit) view.focus();
}

const whitespace = new Compartment();
const sticky = new Compartment();
const map = new Compartment();

let prefs: EditorPrefs = { whitespace: false, stickyScroll: false, minimap: false, vim: false };

const drawn = {
  whitespace: () => (prefs.whitespace ? [highlightWhitespace(), highlightTrailingWhitespace()] : []),
  sticky: () => (prefs.stickyScroll ? stickyScroll() : []),
  map: () => (prefs.minimap ? minimap() : []),
};

const foldLook = EditorView.theme({
  '.cm-foldGutter .cm-gutterElement': { padding: '0 2px', color: '#666677', cursor: 'pointer' },
  '.cm-foldPlaceholder': { backgroundColor: 'rgba(128,136,255,0.18)', border: 'none', color: 'inherit', padding: '0 6px', margin: '0 2px' },
});

/** What a new editor of `text` has of all this. */
export function toolsExtension(text: string): Extension {
  return [languageNameField, vimField, codeFolding(), foldGutter(), foldLook, keymap.of(foldKeymap), indentCompartment.of(indentationConfig(detectIndentation(text))), whitespace.of(drawn.whitespace()), sticky.of(drawn.sticky()), map.of(drawn.map()), vimMode.of([])];
}

/** The preferences of now, in the editor there is and in those that come; `onVim` puts Vim in or takes it out. */
export function setPrefs(view: EditorView, next: Partial<EditorPrefs>, onVim: (on: boolean) => void): void {
  prefs = { ...prefs, ...next };
  view.dispatch({ effects: [whitespace.reconfigure(drawn.whitespace()), sticky.reconfigure(drawn.sticky()), map.reconfigure(drawn.map())] });
  onVim(prefs.vim);
}
export const wantsVim = (): boolean => prefs.vim;

/** Another indentation from here on; with `convert` the text that is there takes it too. */
export function setIndentation(view: EditorView, setting: IndentationSetting, convert: boolean): void {
  view.dispatch({ effects: indentCompartment.reconfigure(indentationConfig(setting)) });
  if (!convert || view.state.readOnly) return;
  const changes = convertIndentationChanges(view.state, setting);
  if (changes.length) view.dispatch({ changes, userEvent: 'input.indent' });
}

/** What the status line says of an editor. */
export function toolsState(state: EditorState) {
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);
  return { line: line.number, column: countColumn(line.text.slice(0, main.head - line.from), state.tabSize) + 1, selected: main.to - main.from, ...currentIndentation(state), language: state.field(languageNameField), vim: state.field(vimField) };
}
