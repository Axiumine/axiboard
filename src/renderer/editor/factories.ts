// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor for island code: the factories and helpers the page's editor
// (editor/codemirror-setup.ts, installed in the registry of app/page-vendors.ts
// by the islands entry) gives, typed from the editor's modules and looked up
// when called, never when this module loads.
//
// Island code imports the editor's modules for their TYPES only (import type):
// importing a value from them would put a second copy of @codemirror in the
// islands bundle, whose extensions and states are foreign to the editor's.
// The one editor instance is always made by these factories (wrap, never
// re-create): <CodeEditor> and <MergeView> are built on them.
import { pageEditor } from '../app/page-vendors';
import type { EditorApi } from '../app/page-vendors';

/** The editor's API (app/page-vendors.ts), every member present. */
type EditorGlobals = {
  [K in EditorGlobalName]-?: NonNullable<EditorApi[K]>;
};

/** The names of the editor's members the views use. */
type EditorGlobalName =
  | 'createCodeEditor'
  | 'createPlanEditor'
  | 'createReadOnlyViewer'
  | 'createEditableViewer'
  | 'createMergeViewer'
  | 'createUnifiedMergeViewer'
  | 'cmHighlightLines'
  | 'cmSyntaxCheck'
  | 'cmOpenSearch'
  | 'cmOpenGotoLine'
  | 'cmFindNext'
  | 'cmOpenSymbolPicker'
  | 'cmDocumentSymbols'
  | 'cmFormatDocument'
  | 'cmNavigate'
  | 'cmRunEditorKeys'
  | 'cmCreatePreviewFind'
  | 'cmGetText'
  | 'cmSetText'
  | 'cmEolChosen'
  | 'cmSetChangeBase'
  | 'cmDetectEol'
  | 'cmNormalizeEol'
  | 'cmEditorPrefs';

/** Whether this page has the editor (the islands entry installed it). */
function editorAvailable(): boolean {
  return typeof pageEditor()?.createCodeEditor === 'function';
}

/** The editor's member `name`, or null when the page does not have it. */
function editorGlobal<K extends EditorGlobalName>(name: K): EditorGlobals[K] | null {
  return pageEditor()?.[name] ?? null;
}

/** The editor's member `name`; throws when the page does not have the editor. */
function requireEditorGlobal<K extends EditorGlobalName>(name: K): EditorGlobals[K] {
  const value = editorGlobal(name);
  if (!value) throw new Error(`The editor bundle (codemirror-bundle.js) is not loaded in this page: no ${name}`);
  return value;
}

/** A function that calls the editor's member `name` when it is called (same arguments, same result). */
function late<K extends Exclude<EditorGlobalName, 'cmEditorPrefs'>>(name: K): EditorGlobals[K];
function late(name: Exclude<EditorGlobalName, 'cmEditorPrefs'>): (...args: unknown[]) => unknown {
  return (...args) => {
    return Reflect.apply(requireEditorGlobal(name), undefined, args) as unknown;
  };
}

/**
 * The editor's factories and helpers, with the types of the editor's modules
 * (core.ts, find.ts, …). Each looks the editor's member up at call time.
 */
const editor = {
  createCodeEditor: late('createCodeEditor'),
  createPlanEditor: late('createPlanEditor'),
  createReadOnlyViewer: late('createReadOnlyViewer'),
  createEditableViewer: late('createEditableViewer'),
  createMergeViewer: late('createMergeViewer'),
  createUnifiedMergeViewer: late('createUnifiedMergeViewer'),
  highlightLines: late('cmHighlightLines'),
  syntaxCheck: late('cmSyntaxCheck'),
  openSearch: late('cmOpenSearch'),
  openGotoLine: late('cmOpenGotoLine'),
  findNext: late('cmFindNext'),
  openSymbolPicker: late('cmOpenSymbolPicker'),
  documentSymbols: late('cmDocumentSymbols'),
  formatDocument: late('cmFormatDocument'),
  navigate: late('cmNavigate'),
  runEditorKeys: late('cmRunEditorKeys'),
  createPreviewFind: late('cmCreatePreviewFind'),
  getText: late('cmGetText'),
  setText: late('cmSetText'),
  setChangeBase: late('cmSetChangeBase'),
  detectEol: late('cmDetectEol'),
  normalizeEol: late('cmNormalizeEol'),
  /** Settings › Editor's preferences (names, labels, get, set, toggle, onChange, sync). */
  prefs: (): EditorGlobals['cmEditorPrefs'] => requireEditorGlobal('cmEditorPrefs'),
};

/** A method's type: it takes the editor's function, of a narrower parameter, whatever a panel calls its view. */
type AsksOfView = { of(view: unknown): boolean }['of'];

/** Whether the user picked the kind of line end of `view` in its status bar; a page without the editor has no such choice. */
function eolChosen(view: unknown): boolean {
  const ask: AsksOfView | null = editorGlobal('cmEolChosen');
  return ask !== null && ask(view);
}

/** What a save says of that choice, as an argument of its own: nothing where none was made. */
const eolChosenArgs = (view: unknown): [true] | [] => (eolChosen(view) ? [true] : []);

/** The same as a field of the save's options. */
const eolChosenFields = (view: unknown): { eolChosen?: true } => (eolChosen(view) ? { eolChosen: true } : {});

export { editor, editorAvailable, editorGlobal, requireEditorGlobal, eolChosen, eolChosenArgs, eolChosenFields };
export type { EditorGlobalName, EditorGlobals };
