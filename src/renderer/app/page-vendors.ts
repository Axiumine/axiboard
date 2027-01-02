// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The libraries a page has that its modules look up when they run, held in a
// module instead of on `window` (R23g part c). Until then app/vendors.ts put
// the editor's factories and helpers (createCodeEditor, cmGetText ...), marked
// and DOMPurify on window under the names the vendor <script> tags gave them,
// and the modules read them there. Now the islands entry installs them once
// (app/install-page-vendors.ts: setPageVendors), and the modules ask this
// registry:
//
//   pageEditor()      the editor's API, or null when this page has none.
//   pageMarked()      the Markdown parser the editor configured; null without.
//   pageDomPurify()   the HTML sanitizer made for this window; null without.
//   pageProjectOpener()  the main window's project switch (selectProject), for
//                     the editor's status bar menu; null in a window without it.
//
// Each reads the page's state when called, never when the module loads. A page
// without the editor (or without a parser or sanitizer) is a state the views
// handle: they check and fall back. The real page has them all, once its entry
// has run; a test that loads a module alone has none, as a page without the
// vendor tags had none.
//
// This module takes no editor module, marked or DOMPurify by value: island code
// reaches the editor through it and must not carry a second copy of @codemirror
// (editor/factories.ts); the packages are imported by the install module.
//
// For tests: bindPageVendors(source) makes the registry read the names of
// `source()` (a test world's window: createCodeEditor, cmGetText, marked,
// DOMPurify ...) at each call instead of the installed values, so a stub a test
// puts on its window is what the modules find, and a name it leaves out is
// absent from the page (testing/page-vendors-window.js does it for the test
// bundles, testing/page-names/app/page-vendors-window.ts for the others).
import type { EditorView } from '@codemirror/view';
import type { EditorState } from '@codemirror/state';
import type { MergeView } from '@codemirror/merge';
import type * as SettingsModelModule from '../../../shared/src/settings-model';
import type * as Core from '../editor/core';
import type * as Languages from '../editor/languages';
import type * as ChangeMarks from '../editor/change-marks';
import type * as SyntaxLint from '../editor/syntax-lint';
import type * as Find from '../editor/find';
import type * as Symbols from '../editor/symbols';
import type * as Format from '../editor/format';
import type * as Navigation from '../editor/navigation';
import type * as Indentation from '../editor/indentation';
import type * as Prefs from '../editor/prefs';

/** Settings › Editor's view of the editor's preferences (editor/codemirror-setup.ts). */
export interface CmEditorPrefs {
  names(): string[];
  label(name: string): string;
  get: typeof Prefs.readPref;
  set: typeof Prefs.setPref;
  toggle: typeof Prefs.togglePref;
  onChange: typeof Prefs.onPrefChange;
  sync(global: Parameters<typeof SettingsModelModule.editorPrefsSync>[0]): void;
}

/**
 * The editor's factories and helpers, typed from the editor's modules (the
 * names the page had them under until R23g; the tests' stubs use them).
 */
export interface EditorApi {
  createCodeEditor: typeof Core.createCodeEditor;
  createPlanEditor: typeof Core.createPlanEditor;
  createReadOnlyViewer: typeof Core.createReadOnlyViewer;
  createEditableViewer: typeof Core.createEditableViewer;
  createMergeViewer: typeof Core.createMergeViewer;
  createUnifiedMergeViewer: typeof Core.createUnifiedMergeViewer;
  cmHighlightLines: typeof Languages.highlightCodeLines;
  /** A file's syntax check without an editor, for its tab: (filename, text) => null | { errors, warnings, first }. */
  cmSyntaxCheck: typeof SyntaxLint.syntaxCheck;
  CMEditorView: typeof EditorView;
  CMEditorState: typeof EditorState;
  CMMergeView: typeof MergeView;
  cmOpenSearch: typeof Find.openSearch;
  cmOpenGotoLine: typeof Find.openGotoLine;
  cmFindNext: (view: EditorView, direction?: number) => boolean;
  cmOpenSymbolPicker: typeof Symbols.openSymbolPicker;
  /** The symbols of a document (functions, classes, headings, keys), for the command palette's @. */
  cmDocumentSymbols: typeof Symbols.documentSymbols;
  /** Format Document (Shift+Alt+F), for the command palette. */
  cmFormatDocument: typeof Format.formatDocument;
  /** Go to what is tied to the symbol at the cursor, a problem, a method or the last edit, for the command palette. */
  cmNavigate: typeof Navigation.navigate;
  cmRunEditorKeys: typeof Find.runEditorKeys;
  cmCreatePreviewFind: typeof Find.createPreviewFind;
  cmGetText: typeof Core.editorText;
  cmSetText: typeof Core.setEditorText;
  cmEolChosen: typeof Core.editorEolChosen;
  cmSetChangeBase: typeof ChangeMarks.setEditorChangeBase;
  cmDetectEol: typeof Indentation.detectEol;
  cmNormalizeEol: typeof Indentation.normalizeEol;
  cmEditorPrefs: CmEditorPrefs;
}

/** What a caller may rely on: any member can be missing (a page, or a test's world, without that part of the editor). */
export type PageEditor = Partial<EditorApi>;

/** What is used of the Markdown parser. */
export interface PageMarked {
  parse(text: string, options?: { walkTokens?: (token: { type: string; href?: string; text?: string }) => void }): string | Promise<string>;
}

/** What is used of DOMPurify: the sanitizer, and the hook the pull requests add to it. */
export interface PageDomPurify {
  sanitize(html: string, options?: object): string;
  addHook?(name: 'afterSanitizeAttributes', fn: (node: Element) => void): void;
}

/** Opens a project in the main window (views/projects/drawers-render.ts selectProject, as an opener reveals the main window first). */
export type ProjectOpener = (projectId: string, options?: { tab?: string }) => void;

/** What the islands entry installs. */
export interface PageVendors {
  editor?: EditorApi;
  marked?: PageMarked;
  domPurify?: PageDomPurify;
  /** The main window's project switch: only the index page has one. */
  selectProject?: ProjectOpener;
}

/** What a test's world gives under the names the page had: the editor's, the parser, the sanitizer, the project switch. */
type VendorWorld = PageEditor & { marked?: PageMarked; DOMPurify?: PageDomPurify; selectProject?: ProjectOpener };

let installed: PageVendors = {};
let source: (() => VendorWorld) | null = null;

/** The libraries this page has (the islands entry calls it once: app/install-page-vendors.ts). */
export function setPageVendors(vendors: PageVendors): void {
  installed = { ...installed, ...vendors };
}

/**
 * Makes the registry read the names of `from()` (see above); null puts the page's own state back.
 * For tests: nothing in the app calls it.
 */
export function bindPageVendors(from: (() => object) | null): void {
  source = from;
}

/** The editor's API, or null when the page has none (a member can still be missing from a test's world). */
export function pageEditor(): PageEditor | null {
  return source ? source() : (installed.editor ?? null);
}

/** The Markdown parser, or null when the page has none. */
export function pageMarked(): PageMarked | null {
  return source ? (source().marked ?? null) : (installed.marked ?? null);
}

/** The HTML sanitizer, or null when the page has none. */
export function pageDomPurify(): PageDomPurify | null {
  return source ? (source().DOMPurify ?? null) : (installed.domPurify ?? null);
}

/** The main window's project switch, or null in a window without it (a file window). */
export function pageProjectOpener(): ProjectOpener | null {
  return source ? (source().selectProject ?? null) : (installed.selectProject ?? null);
}
