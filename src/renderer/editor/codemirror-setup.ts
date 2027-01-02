// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor of every window, as an API object (app/page-vendors.ts types it;
// the islands reach it through editor/factories.ts): createEditorApi() makes it,
// and app/install-page-vendors.ts, which the page's islands entry calls where
// the page's codemirror-bundle.js tag was until R24, puts it in the registry
// (no window global any more). The editor itself is here in editor/: core.ts
// makes it, the other modules are its parts.
import { EditorView } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { MergeView } from '@codemirror/merge';
import { marked } from 'marked';
import { createCodeEditor, setEditorText, editorText, editorEolChosen, createPlanEditor, createReadOnlyViewer, createEditableViewer, createMergeViewer, createUnifiedMergeViewer } from './core';
import { highlightCodeLines } from './languages';
import { setEditorChangeBase } from './change-marks';
import { syntaxCheck } from './syntax-lint';
import { openSearch, openGotoLine, findNext, findPrevious, runEditorKeys, createPreviewFind } from './find';
import { documentSymbols, openSymbolPicker } from './symbols';
import { formatDocument } from './format';
import { navigate } from './navigation';
import { detectEol, normalizeEol } from './indentation';
import { PREFS, readPref, setPref, togglePref, onPrefChange } from './prefs';
// The modules the add-ons loaded later (editor/addons.ts) use as their own.
import * as cmState from '@codemirror/state';
import * as cmView from '@codemirror/view';
import * as cmLanguage from '@codemirror/language';
import * as cmCommands from '@codemirror/commands';
import * as cmSearch from '@codemirror/search';
import * as cmAutocomplete from '@codemirror/autocomplete';
import * as cmLint from '@codemirror/lint';
import * as lezerCommon from '@lezer/common';
import * as lezerHighlight from '@lezer/highlight';
import * as lezerLr from '@lezer/lr';
import * as markedModule from 'marked';
import * as langHtml from '@codemirror/lang-html';
import * as langCss from '@codemirror/lang-css';
import * as langJavascript from '@codemirror/lang-javascript';
import * as lezerJavascript from '@lezer/javascript';
import * as lezerHtml from '@lezer/html';
import * as lezerCss from '@lezer/css';
import { EDITOR_PREFS, editorPrefsSync } from '../../../shared/src/settings-model';
import type { CmEditorPrefs, EditorApi } from '../app/page-vendors';
import { optionalApi } from '../state/optional-api';

/** The saved global settings, as the main window has them (only editorPrefs is read). */
type StoredGlobal = Parameters<typeof editorPrefsSync>[0];

/**
 * The packages the add-ons share with the editor (scripts/editor-chunks.mjs
 * checks the build keeps one copy of each). Until R24 the add-ons took them
 * from here on window.__axEditorModules; they import them now, and Vite makes
 * the one copy, so nothing reads this: test/editor-settings.test.js holds the
 * list to the build's.
 */
export const EDITOR_SHARED_MODULES = {
  '@codemirror/state': cmState,
  '@codemirror/view': cmView,
  '@codemirror/language': cmLanguage,
  '@codemirror/commands': cmCommands,
  '@codemirror/search': cmSearch,
  '@codemirror/autocomplete': cmAutocomplete,
  '@codemirror/lint': cmLint,
  '@lezer/common': lezerCommon,
  '@lezer/highlight': lezerHighlight,
  '@lezer/lr': lezerLr,
  marked: markedModule,
  '@codemirror/lang-html': langHtml,
  '@codemirror/lang-css': langCss,
  '@codemirror/lang-javascript': langJavascript,
  '@lezer/javascript': lezerJavascript,
  '@lezer/html': lezerHtml,
  '@lezer/css': lezerCss,
};

/** The language servers' switch is the main process's: this window follows it. */
function followLanguageServers(): void {
  const api = optionalApi();
  if (api?.getLanguageServers) {
    const follow = (on: unknown) => {
      if (readPref('languageServers') !== !!on) setPref('languageServers', !!on, { fromApp: true });
    };
    api.getLanguageServers().then(follow, () => {});
    if (api.onLanguageServersChanged) api.onLanguageServersChanged(follow);
  }
}

/** The editor's preferences (editor/prefs.ts), for Settings › Editor. */
function editorPrefsApi() {
  return {
    names: () => [...PREFS.keys()],
    label: (name: string) => PREFS.get(name)?.label ?? name,
    get: readPref,
    set: setPref,
    toggle: togglePref,
    onChange: onPrefChange,
    // The main window's copy of the global settings: apply what differs from
    // this window's choices (fromApp: no write back), and, the first time the
    // settings hold no editorPrefs, save this window's choices there.
    sync(global: StoredGlobal) {
      const current: Record<string, boolean> = {};
      // The language servers are a setting of their own, not part of editorPrefs.
      for (const { name } of EDITOR_PREFS) if (name !== 'languageServers') current[name] = readPref(name);
      const { migrate, apply } = editorPrefsSync(global || {}, current);
      for (const [name, on] of Object.entries(apply)) setPref(name, on, { fromApp: true });
      if (migrate && optionalApi()?.patchSetting) void window.api.patchSetting('global', { editorPrefs: migrate });
    },
  } satisfies CmEditorPrefs;
}

/**
 * What codemirror-bundle.js did when it loaded, as an object: the editor's
 * factories and helpers, the language servers' switch followed, marked set
 * up. Once per page.
 */
export function createEditorApi(): EditorApi {
  followLanguageServers();
  marked.setOptions({ breaks: true, gfm: true });

  return {
    createCodeEditor,
    createPlanEditor,
    createReadOnlyViewer,
    createEditableViewer,
    createMergeViewer,
    createUnifiedMergeViewer,
    cmHighlightLines: highlightCodeLines,
    cmSyntaxCheck: syntaxCheck,
    CMEditorView: EditorView,
    CMEditorState: EditorState,
    CMMergeView: MergeView,
    // The bars and keys, for the panels around an editor (their toolbars and previews).
    cmOpenSearch: openSearch,
    cmOpenGotoLine: openGotoLine,
    cmFindNext: (view: EditorView, direction = 1) => (direction < 0 ? findPrevious(view) : findNext(view)),
    cmOpenSymbolPicker: openSymbolPicker,
    cmDocumentSymbols: documentSymbols,
    cmFormatDocument: formatDocument,
    cmNavigate: navigate,
    cmRunEditorKeys: runEditorKeys,
    cmCreatePreviewFind: createPreviewFind,
    // The text with its file's line breaks, and a file read again put in place.
    cmGetText: editorText,
    cmSetText: setEditorText,
    // Whether the user picked its kind of line end, which a save says.
    cmEolChosen: editorEolChosen,
    // What the gutter's change marks are measured from.
    cmSetChangeBase: setEditorChangeBase,
    cmDetectEol: detectEol,
    cmNormalizeEol: normalizeEol,
    cmEditorPrefs: editorPrefsApi(),
  };
}
