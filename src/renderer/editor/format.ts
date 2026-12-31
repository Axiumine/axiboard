// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Format Document (Shift+Alt+F) and Format Selection (Cmd+K Cmd+F, Ctrl+K
// Ctrl+F elsewhere), as VS Code's, in an editable editor.
//
// JSON is formatted here, with jsonc-parser (the package, imported): the file's indentation and line breaks, its comments kept. A
// file on disk of another language goes to the main process (formatter.js:
// the project's Prettier, else the app's); a language Prettier does not know
// goes to the file's language server when it formats. The change is the
// smallest one that turns the text into the formatted one, one undo step, so
// the cursor stays where it was. Nothing formats on save.
import type { EditorState, Text } from '@codemirror/state';
import * as JsoncParserModule from 'jsonc-parser';
import { EditorView, keymap } from '@codemirror/view';
import { editorContext } from './prefs';
import { currentIndentation, eolField } from './indentation';
import { languageNameField } from './languages';
import { linkOf, flash } from './lsp-hook';
import { saidBy } from '../../common/unknown-values';
import { optionalApi } from '../state/optional-api';

/** What formatJson needs of jsonc-parser (the jsonc-parser package). */
type JsonFormatter = Pick<typeof JsoncParserModule, 'format' | 'applyEdits'>;

interface FormatJsonOptions {
  range?: { from: number; to: number } | null;
  insertSpaces?: boolean;
  size?: number;
  eol?: string;
}

/** What the main process answers to editor-format. */
interface FormatResult {
  unsupported?: boolean;
  formatted?: string;
  ignored?: boolean;
  error?: unknown;
  message?: string;
}

/** The smallest change from `current` to `next`: the part between their common start and end. */
function minimalChange(current: string, next: string): { from: number; to: number; insert: string } | null {
  let start = 0;
  const max = Math.min(current.length, next.length);
  while (start < max && current.charCodeAt(start) === next.charCodeAt(start)) start++;
  let endCurrent = current.length;
  let endNext = next.length;
  while (endCurrent > start && endNext > start && current.charCodeAt(endCurrent - 1) === next.charCodeAt(endNext - 1)) {
    endCurrent--;
    endNext--;
  }
  if (start === endCurrent && start === endNext) return null;
  return { from: start, to: endCurrent, insert: next.slice(start, endNext) };
}

/** `text` (or [from, to) of it) formatted as JSON by `parser`. */
function formatWith(parser: JsonFormatter, text: string, { range = null, insertSpaces = true, size = 2, eol = '\n' }: FormatJsonOptions): string {
  const edits = parser.format(text, range ? { offset: range.from, length: range.to - range.from } : undefined, {
    tabSize: size,
    insertSpaces,
    eol,
    insertFinalNewline: /\n$/.test(text),
  });
  return parser.applyEdits(text, edits);
}

/** `text` (or [from, to) of it) formatted as JSON with jsonc-parser; null when it cannot. */
function formatJson(text: string, options: FormatJsonOptions = {}, parser: JsonFormatter | null = JsoncParserModule): string | null {
  return parser ? formatWith(parser, text, options) : null;
}

function isJson(state: EditorState, file?: string | null): boolean {
  const name = state.field(languageNameField, false);
  return name === 'JSON' || /\.(json|jsonc|json5)$/i.test(file || '');
}

/** Put the formatted text in, unless the text changed meanwhile. */
function applyFormatted(view: EditorView, doc: Text, formatted: string): boolean {
  if (view.state.doc !== doc) return false;
  const change = minimalChange(doc.toString(), formatted.replace(/\r\n?/g, '\n'));
  if (change) view.dispatch({ changes: change, userEvent: 'format' });
  return true;
}

/** The selection to format: the main one, or its line when it is a cursor. */
function selectedRange(state: EditorState): { from: number; to: number } {
  const sel = state.selection.main;
  if (!sel.empty) return { from: sel.from, to: sel.to };
  const line = state.doc.lineAt(sel.head);
  return { from: line.from, to: line.to };
}

/** JSON is formatted here: `text` as formatted put in, or why it cannot be said. */
function formatAsJson(view: EditorView, doc: Text, text: string, options: FormatJsonOptions): void {
  let formatted: string;
  try {
    formatted = formatWith(JsoncParserModule, text, options);
  } catch (err) {
    flash(view, `Could not format: ${saidBy(err)}`);
    return;
  }
  applyFormatted(view, doc, formatted);
}

/** What the main process's formatter answered, put in or said; false when the language is not one it knows. */
function tookAnswer(view: EditorView, doc: Text, result: FormatResult): boolean {
  if (typeof result.formatted === 'string') {
    applyFormatted(view, doc, result.formatted);
    return true;
  }
  if (result.ignored || result.error) {
    flash(view, result.message || 'Could not format');
    return true;
  }
  return false;
}

/** A language Prettier does not know: the language server's formatting, or a word that there is none. */
async function formatByServer(view: EditorView, state: EditorState, range: { from: number; to: number } | null): Promise<void> {
  const link = linkOf(view);
  if (link && link.connection && (await link.connection.format(view, range))) return;
  flash(view, `No formatter for ${state.field(languageNameField, false) || 'this file'}`);
}

/** Whether the main process of this window formats files. */
const mainFormats = (): boolean => typeof window !== 'undefined' && !!optionalApi()?.editorFormat;

async function runFormat(view: EditorView, selectionOnly: boolean): Promise<void> {
  const { state } = view;
  const doc = state.doc;
  const context = state.facet(editorContext);
  const indentation = currentIndentation(state);
  const eol = state.field(eolField, false) || '\n';
  const range = selectionOnly ? selectedRange(state) : null;
  const text = doc.toString();

  if (isJson(state, context.file)) {
    formatAsJson(view, doc, text, { range, insertSpaces: indentation.insertSpaces, size: indentation.size, eol: '\n' });
    return;
  }

  let result: FormatResult = { unsupported: true };
  if (context.file && mainFormats()) {
    result = (await window.api.editorFormat({ filePath: context.file, text, range, indentation, eol })) || { unsupported: true };
  }
  if (!tookAnswer(view, doc, result)) await formatByServer(view, state, range);
}

function formatCommand(selectionOnly: boolean) {
  return (view: EditorView): boolean => {
    if (view.state.readOnly) return false;
    void runFormat(view, selectionOnly);
    return true;
  };
}

const formatDocument = formatCommand(false);
const formatSelection = formatCommand(true);

// Shift+Alt+F by its key, not its character: on a Mac Option+Shift+F types Ï,
// and CodeMirror leaves Option combinations there to the keyboard.
const formatKeyByCode = EditorView.domEventHandlers({
  keydown(event, view) {
    if (event.code !== 'KeyF' || !event.altKey || !event.shiftKey || event.metaKey || event.ctrlKey) return false;
    if (!formatDocument(view)) return false;
    event.preventDefault();
    return true;
  },
});

const formatKeymap = [
  keymap.of([
    { key: 'Shift-Alt-f', run: formatDocument, preventDefault: true },
    { key: 'Mod-k Mod-f', run: formatSelection, preventDefault: true },
  ]),
  formatKeyByCode,
];

export { formatKeymap, formatDocument, formatSelection, formatJson, minimalChange };
