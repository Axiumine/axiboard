// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The find and replace bar, as VS Code's find widget, and the go-to-line bar.
//
// Find: Match Case, Match Whole Word, Use Regular Expression (text-search.js,
// the same rules as the Files tab's Search), Find in Selection, a history of
// what was searched (Up and Down), a query of several lines (Ctrl+Enter), and
// the matches marked on the scrollbar. Replace, in an editable editor: the
// current match or all of them, undoable, with $1 and \u \U \l \L for a
// regular expression and Preserve Case. Alt+Enter turns the matches into
// cursors. The same bar searches a rendered preview (a DOM target), without
// Replace.
//
// Keys (bindings in the scope 'ax-editor-keys', which a panel around an
// editor runs for its own toolbar with runEditorKeys):
//   Cmd/Ctrl+F find, ⌥⌘F (Ctrl+H elsewhere) replace,
//   F3 / Shift+F3 and on macOS Cmd+G / Shift+Cmd+G the next and previous match,
//   Cmd+E (macOS) the selection as what to find, Ctrl+G go to line,
//   Cmd/Ctrl+S a 'cm-save' event for the panel around the editor.
import { EditorView, ViewPlugin, keymap, runScopeHandlers } from '@codemirror/view';
import { EditorSelection } from '@codemirror/state';
import * as TextSearchLib from '../../../shared/src/text-search';
import { readHistory, pushHistory } from '../ui/find/find-history';
import { FIND_ICONS, findBarMarkup } from '../ui/find/find-bar-markup';
import { domTarget } from './find-preview-target';
import { present } from '../../common/present';
import { textOr } from '../../common/unknown-values';
import { FIND_OPTIONS } from './find-types';
import type { BarHost, FindBar, FindTarget, GotoLineBar, OpenOptions } from './find-types';
import { searchState, setSearchQuery, searchHighlighter, matchRuler, searchTheme } from './find-state';
import { close, countText, findAll, findNext as nextInBar, goToFrom, isOpen, onClick, open, replaceAll, replaceOne, setOption, sizeToLines, step, useSelection, type BarState } from './find-bar';
import { onKey } from './find-bar-keys';

const MATCH_LIMIT = TextSearchLib.MATCH_LIMIT;
const LARGE_DOC = 1024 * 1024;
const KEY_SCOPE = 'ax-editor-keys';

const isMacPlatform = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

// The document's matches and where to go next are text-search.js's (shared with
// the phone's editor, scripts/editor-page/find.js there).
const editorRegExp = TextSearchLib.documentRegExp;
const findMatches = TextSearchLib.findAllMatches;
const firstMatchAfter = TextSearchLib.firstMatchAfter;
const nextMatchIndex = TextSearchLib.nextMatchIndex;

// ── Targets: an editor, or a rendered preview ──────────────────────

/** What the bar starts with: the selection when it is of one line, else the word at the cursor. */
function editorSeed(view: EditorView): string {
  const sel = view.state.selection.main;
  if (!sel.empty) {
    const text = view.state.sliceDoc(sel.from, sel.to);
    return text.includes('\n') ? '' : text;
  }
  const word = view.state.wordAt(sel.head);
  return word ? view.state.sliceDoc(word.from, word.to) : '';
}

/** What "Find in Selection" searches: the selections, or the cursor's line. */
function selectionScope(view: EditorView) {
  const ranges = view.state.selection.ranges.filter((r) => !r.empty).map((r) => ({ from: r.from, to: r.to }));
  if (ranges.length) return ranges;
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  return [{ from: line.from, to: line.to }];
}

/** Each match a cursor, the one at `main` the main one. */
function selectMatches(view: EditorView, matches: readonly { from: number; to: number }[], main: number) {
  if (!matches.length) return;
  view.dispatch({
    selection: EditorSelection.create(
      matches.map((m) => EditorSelection.range(m.from, m.to)),
      Math.max(0, main),
    ),
    effects: EditorView.scrollIntoView(present(matches[Math.max(0, main)], 'the main match').from, { y: 'center' }),
    userEvent: 'select',
  });
  view.focus();
}

/** What the bar searches in an editor: the matches are the editor state's. */
function editorTarget(view: EditorView): FindTarget {
  return {
    view,
    canReplace: () => view.state.facet(EditorView.editable) && !view.state.readOnly,
    seed: () => editorSeed(view),
    scopeFromSelection: () => selectionScope(view),
    setQuery(regex, scope) {
      view.dispatch({ effects: setSearchQuery.of(regex ? { regex, scope } : null) });
    },
    matches() {
      const s = view.state.field(searchState, false);
      return s ? s.matches : [];
    },
    selection() {
      return view.state.selection.main;
    },
    activeIndex(matches) {
      const sel = view.state.selection.main;
      return matches.findIndex((m) => m.from === sel.from && m.to === sel.to);
    },
    reveal(match) {
      view.dispatch({ selection: { anchor: match.from, head: match.to }, effects: EditorView.scrollIntoView(match.from, { y: 'center' }) });
    },
    selectAll: (matches, main) => selectMatches(view, matches, main),
    text: () => view.state.doc.toString(),
    textOf: (m) => view.state.sliceDoc(m.from, m.to),
    replace(changes, userEvent) {
      view.dispatch({ changes, userEvent });
    },
    large: () => view.state.doc.length > LARGE_DOC,
    focus: () => view.focus(),
    gotoLine: () => openGotoLine(view),
    save: () => view.dom.dispatchEvent(new CustomEvent('cm-save', { bubbles: true })),
  };
}

// ── The bar ─────────────────────────────────────────────────────────

/** The bar's element with its markup, put in `parent`. */
function barElement(parent: HTMLElement, mac: boolean): HTMLElement {
  const keyHint = (m: string, o: string) => (mac ? m : o);
  const bar = document.createElement('div');
  bar.className = 'terminal-search-bar cm-find-bar';
  bar.style.display = 'none';
  // eslint-disable-next-line no-unsanitized/property -- findBarMarkup writes only the bar's own icons, words and key names: no text from outside
  bar.innerHTML = findBarMarkup(keyHint);
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  parent.appendChild(bar);
  return bar;
}

/** The state of a bar just made: its parts, its options off, no search yet. */
function barState(bar: HTMLElement, target: FindTarget, mac: boolean, onReplaceInSource: (() => void) | null): BarState {
  const replaceRow = present(bar.querySelector<HTMLElement>('.cm-replace-row'), 'replace row');
  const toggle = present(bar.querySelector<HTMLElement>('.cm-find-toggle'), 'replace toggle');
  return {
    mac,
    bar,
    target,
    onReplaceInSource,
    input: present(bar.querySelector<HTMLTextAreaElement>('.cm-find-input'), 'find field'),
    replaceInput: present(bar.querySelector<HTMLTextAreaElement>('.cm-replace-input'), 'replace field'),
    replaceRow,
    toggle,
    countEl: present(bar.querySelector<HTMLElement>('.terminal-search-count'), 'count'),
    options: { matchCase: false, wholeWord: false, isRegex: false, inSelection: false, preserveCase: false },
    historyAt: { find: -1, replace: -1 },
    showReplace(show) {
      const on = show && target.canReplace();
      replaceRow.hidden = !on;
      // eslint-disable-next-line no-unsanitized/property -- one of two icons written in find-bar-markup.ts
      toggle.innerHTML = on ? FIND_ICONS.chevronDown : FIND_ICONS.chevronRight;
      toggle.setAttribute('aria-expanded', String(on));
      bar.classList.toggle('has-replace', on);
    },
    regex: null,
    scope: null,
    inputTimer: undefined,
  };
}

/** Searching while typing, the keys and the buttons. */
function listenToBar(state: BarState): void {
  const { bar, target, input, replaceInput, toggle } = state;
  input.addEventListener('input', () => {
    sizeToLines(input);
    state.historyAt.find = -1;
    const run = () => {
      findAll(state);
      if (target.matches().length) goToFrom(state, target.selection().from);
    };
    clearTimeout(state.inputTimer);
    // A large document is searched once the typing pauses.
    if (target.large()) state.inputTimer = setTimeout(run, 200);
    else run();
  });
  replaceInput.addEventListener('input', () => {
    sizeToLines(replaceInput);
    state.historyAt.replace = -1;
  });
  bar.addEventListener('keydown', (e) => onKey(state, e));
  toggle.addEventListener('click', () => {
    if (target.canReplace()) state.showReplace(!!state.replaceRow.hidden);
    else if (state.onReplaceInSource) state.onReplaceInSource();
  });
  for (const name of FIND_OPTIONS) bar.querySelectorAll<HTMLElement>(`.cm-find-opt[data-opt="${name}"]`).forEach((b) => b.addEventListener('click', () => setOption(state, name)));
  onClick(bar, '.terminal-search-next', () => step(state, 1));
  onClick(bar, '.terminal-search-prev', () => step(state, -1));
  onClick(bar, '.terminal-search-close', () => close(state));
  onClick(bar, '.cm-replace-one', () => replaceOne(state));
  onClick(bar, '.cm-replace-all', () => replaceAll(state));
}

/**
 * A find bar in `parent` for `target` (editorTarget or domTarget). With
 * `onReplaceInSource`, the replace toggle of a target that cannot replace
 * (a preview) asks for the source instead.
 */
function createFindBar(parent: HTMLElement, target: FindTarget, { onReplaceInSource = null }: { onReplaceInSource?: (() => void) | null } = {}): FindBar {
  const mac = isMacPlatform();
  const bar = barElement(parent, mac);
  const state = barState(bar, target, mac, onReplaceInSource);
  listenToBar(state);

  return {
    open: (opts) => open(state, opts),
    close: (opts) => close(state, opts),
    findNext: (direction) => nextInBar(state, direction),
    useSelection: () => useSelection(state),
    isOpen: () => isOpen(state),
    bar,
    /** The editor's text changed: the count follows (the matches are already the state's). */
    refreshCount() {
      if (isOpen(state)) state.countEl.textContent = countText(state);
    },
    /** The rendered text was drawn again: search it again. */
    refresh() {
      if (isOpen(state)) findAll(state);
    },
  };
}

// ── The bars of an editor ───────────────────────────────────────────
// Kept on the editor's parent element (as _cmSearchBar and _cmGotoLine), so
// that a panel that creates a new editor in the same element clears them.

function searchBarOf(view: EditorView): FindBar {
  const parent: BarHost = present(view.dom.parentElement, 'editor parent');
  if (!parent._cmSearchBar) parent._cmSearchBar = createFindBar(parent, editorTarget(view));
  return parent._cmSearchBar;
}

function openSearch(view: EditorView, opts: OpenOptions = {}): boolean {
  const parent: BarHost | null = view.dom.parentElement;
  if (!parent) return false;
  if (parent._cmGotoLine) parent._cmGotoLine.close({ focus: false });
  searchBarOf(view).open(opts);
  return true;
}

function closeSearch(view: EditorView): boolean {
  const bar = view.dom.parentElement && (view.dom.parentElement as BarHost)._cmSearchBar;
  if (!bar || !bar.isOpen()) return false;
  bar.close();
  return true;
}

const findNext = (view: EditorView): boolean => {
  if (!view.dom.parentElement) return false;
  searchBarOf(view).findNext(1);
  return true;
};
const findPrevious = (view: EditorView): boolean => {
  if (!view.dom.parentElement) return false;
  searchBarOf(view).findNext(-1);
  return true;
};
const useSelectionForFind = (view: EditorView): boolean => {
  if (!view.dom.parentElement) return false;
  searchBarOf(view).useSelection();
  return true;
};
const saveCommand = (view: EditorView): boolean => {
  view.dom.dispatchEvent(new CustomEvent('cm-save', { bubbles: true }));
  return true;
};

// ── Go to line (Ctrl+G) ─────────────────────────────────────────────

/** "12", "12:5" or "12,5" as { line, column }, null for anything else. */
function parseLineTarget(text: unknown): { line: number; column: number } | null {
  const typed = textOr(text).trim();
  // A colon may come first; what is left is a number, or two with a colon or a comma between.
  const parts = (typed.startsWith(':') ? typed.slice(1) : typed).split(/[:,]/).map((part) => part.trim());
  if (parts.length > 2 || !parts.every((part) => /^\d+$/.test(part))) return null;
  const [line, column = '1'] = parts;
  return { line: Number(line), column: Number(column) };
}

/** Puts the cursor at the typed line; says why not, and false, when it cannot. */
function gotoTypedLine(view: EditorView, typed: string, countEl: HTMLElement): boolean {
  const targetLine = parseLineTarget(typed);
  if (!targetLine || targetLine.line < 1) {
    countEl.textContent = 'Invalid';
    return false;
  }
  const doc = view.state.doc;
  if (targetLine.line > doc.lines) {
    countEl.textContent = `Max: ${doc.lines}`;
    return false;
  }
  const line = doc.line(targetLine.line);
  const pos = line.from + Math.min(Math.max(0, targetLine.column - 1), line.length);
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
  return true;
}

/** The go-to-line field's keys: Escape, Cmd/Ctrl+F and +S, and Enter to go. */
function onGotoKey(e: KeyboardEvent, view: EditorView, mac: boolean, { input, countEl, close }: { input: HTMLInputElement; countEl: HTMLElement; close: () => void }): void {
  const mod = mac ? e.metaKey : e.ctrlKey;
  if (e.key === 'Escape') {
    close();
    e.preventDefault();
    e.stopPropagation();
  } else if (e.key === 'f' && mod) {
    openSearch(view, { replace: mac ? e.altKey : false });
    e.preventDefault();
  } else if (e.key === 's' && mod) {
    saveCommand(view);
    e.preventDefault();
  } else if (e.key === 'Enter') {
    if (gotoTypedLine(view, input.value, countEl)) close();
    e.preventDefault();
  }
}

function createGotoLineBar(parent: HTMLElement, view: EditorView): GotoLineBar {
  const bar = document.createElement('div');
  bar.className = 'terminal-search-bar';
  bar.style.display = 'none';
  bar.innerHTML = `
    <input type="text" class="terminal-search-input" placeholder="Go to line (line:column)" aria-label="Go to line" style="width:160px" />
    <span class="terminal-search-count"></span>
    <button type="button" class="terminal-search-close" title="Close (Escape)" aria-label="Close">&times;</button>
  `;
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  parent.appendChild(bar);

  const input = present(bar.querySelector<HTMLInputElement>('.terminal-search-input'), 'line field');
  const countEl = present(bar.querySelector<HTMLElement>('.terminal-search-count'), 'count');

  function open() {
    bar.style.display = 'flex';
    input.value = '';
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    countEl.textContent = `${line.number} of ${view.state.doc.lines}`;
    input.focus();
  }

  function close({ focus = true }: { focus?: boolean } = {}) {
    if (bar.style.display === 'none') return;
    bar.style.display = 'none';
    input.value = '';
    countEl.textContent = '';
    if (focus) view.focus();
  }

  const mac = isMacPlatform();
  input.addEventListener('keydown', (e) => onGotoKey(e, view, mac, { input, countEl, close }));
  onClick(bar, '.terminal-search-close', () => close());

  return { open, close };
}

function openGotoLine(view: EditorView): boolean {
  const parent: BarHost | null = view.dom.parentElement;
  if (!parent) return false;
  if (parent._cmSearchBar) parent._cmSearchBar.close({ focus: false });
  if (!parent._cmGotoLine) parent._cmGotoLine = createGotoLineBar(parent, view);
  parent._cmGotoLine.open();
  return true;
}

// ── Keys ────────────────────────────────────────────────────────────

/**
 * The bars' keys, in the editor and in KEY_SCOPE (runEditorKeys). Escape
 * closes the find bar first; with it closed it does nothing here.
 */
function findKeymap() {
  const scope = `editor ${KEY_SCOPE}`;
  return keymap.of([
    { key: 'Mod-f', run: (view) => openSearch(view), scope, preventDefault: true },
    { mac: 'Mod-Alt-f', win: 'Ctrl-h', linux: 'Ctrl-h', run: (view) => openSearch(view, { replace: true }), scope, preventDefault: true },
    { key: 'F3', run: findNext, shift: findPrevious, scope, preventDefault: true },
    { mac: 'Mod-g', run: findNext, shift: findPrevious, scope, preventDefault: true },
    { mac: 'Mod-e', run: useSelectionForFind, scope, preventDefault: true },
    { key: 'Ctrl-g', run: (view) => openGotoLine(view), scope, preventDefault: true },
    { key: 'Mod-s', run: saveCommand, scope, preventDefault: true },
    { key: 'Escape', run: closeSearch },
  ]);
}

/**
 * Run the editor's own keys (find, replace, go to line, save, go to symbol)
 * for a key pressed outside its text: on the panel's toolbar, or when the
 * editor is read-only and its frame has the focus. True when one ran.
 */
function runEditorKeys(view: EditorView, event: KeyboardEvent): boolean {
  return runScopeHandlers(view, event, KEY_SCOPE);
}

/**
 * The find bar's count follows edits, and in a read-only editor the keys work
 * from anywhere inside it (its text and gutters are not the content's focus).
 */
const findSupport = [
  searchState,
  searchHighlighter,
  matchRuler,
  searchTheme,
  EditorView.updateListener.of((update) => {
    if (!update.docChanged) return;
    const bar = update.view.dom.parentElement && (update.view.dom.parentElement as BarHost)._cmSearchBar;
    if (bar) bar.refreshCount();
  }),
];

/**
 * Keys pressed on an editor's frame (its gutters, or the whole of a read-only
 * viewer that took the focus) reach the bindings too. The frame can take the
 * focus with a click, not with Tab.
 */
const frameKeys = ViewPlugin.fromClass(
  class {
    declare view: EditorView;
    declare handler: (event: KeyboardEvent) => void;
    constructor(view: EditorView) {
      this.view = view;
      this.handler = (event) => {
        if (event.defaultPrevented) return;
        if (runEditorKeys(view, event)) event.preventDefault();
      };
      if (!view.dom.hasAttribute('tabindex')) view.dom.setAttribute('tabindex', '-1');
      view.dom.addEventListener('keydown', this.handler);
    }
    destroy() {
      this.view.dom.removeEventListener('keydown', this.handler);
    }
  },
);

/** A find bar over rendered text (a preview), in `host`: find only. */
function createPreviewFind(host: HTMLElement, root: HTMLElement, opts: { onReplaceInSource?: (() => void) | null } = {}) {
  const target = domTarget(root);
  const bar = createFindBar(host, target, opts);
  return { ...bar, clear: target.clear };
}

export {
  MATCH_LIMIT,
  KEY_SCOPE,
  editorRegExp,
  findMatches,
  nextMatchIndex,
  firstMatchAfter,
  parseLineTarget,
  searchState,
  setSearchQuery,
  findSupport,
  frameKeys,
  findKeymap,
  runEditorKeys,
  openSearch,
  closeSearch,
  openGotoLine,
  findNext,
  findPrevious,
  useSelectionForFind,
  saveCommand,
  createFindBar,
  editorTarget,
  domTarget,
  createPreviewFind,
  pushHistory,
  readHistory,
};
