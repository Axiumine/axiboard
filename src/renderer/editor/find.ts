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
import { rangesOfMatches } from '../ui/find/text-node-ranges';
import { searchedText } from './searched-text';
import { present } from '../../common/present';
import { FIND_OPTIONS } from './find-types';
import type { BarHost, FindBar, FindTarget, GotoLineBar, OpenOptions, PreviewMatch } from './find-types';
import { searchState, setSearchQuery, searchHighlighter, matchRuler, searchTheme } from './find-state';
import {
  close, countText, findAll, findNext as nextInBar, goToFrom, isOpen, onClick, open, replaceAll, replaceOne,
  setOption, sizeToLines, step, useSelection, type BarState,
} from './find-bar';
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

/** What the bar searches in an editor: the matches are the editor state's. */
function editorTarget(view: EditorView): FindTarget {
  return {
    view,
    canReplace: () => view.state.facet(EditorView.editable) && !view.state.readOnly,
    seed() {
      const sel = view.state.selection.main;
      if (!sel.empty) {
        const text = view.state.sliceDoc(sel.from, sel.to);
        return text.includes('\n') ? '' : text;
      }
      const word = view.state.wordAt(sel.head);
      return word ? view.state.sliceDoc(word.from, word.to) : '';
    },
    scopeFromSelection() {
      const ranges = view.state.selection.ranges.filter(r => !r.empty).map(r => ({ from: r.from, to: r.to }));
      if (ranges.length) return ranges;
      const line = view.state.doc.lineAt(view.state.selection.main.head);
      return [{ from: line.from, to: line.to }];
    },
    setQuery(regex, scope) { view.dispatch({ effects: setSearchQuery.of(regex ? { regex, scope } : null) }); },
    matches() { const s = view.state.field(searchState, false); return s ? s.matches : []; },
    selection() { return view.state.selection.main; },
    activeIndex(matches) {
      const sel = view.state.selection.main;
      return matches.findIndex(m => m.from === sel.from && m.to === sel.to);
    },
    reveal(match) {
      view.dispatch({ selection: { anchor: match.from, head: match.to }, effects: EditorView.scrollIntoView(match.from, { y: 'center' }) });
    },
    selectAll(matches, main) {
      if (!matches.length) return;
      view.dispatch({
        selection: EditorSelection.create(matches.map(m => EditorSelection.range(m.from, m.to)), Math.max(0, main)),
        effects: EditorView.scrollIntoView(matches[Math.max(0, main)].from, { y: 'center' }),
        userEvent: 'select',
      });
      view.focus();
    },
    text: () => view.state.doc.toString(),
    textOf: m => view.state.sliceDoc(m.from, m.to),
    replace(changes, userEvent) { view.dispatch({ changes, userEvent }); },
    large: () => view.state.doc.length > LARGE_DOC,
    focus: () => view.focus(),
    gotoLine: () => openGotoLine(view),
    save: () => view.dom.dispatchEvent(new CustomEvent('cm-save', { bubbles: true })),
  };
}

/** Takes away the marks of a preview's matches. */
function clearPreviewHighlights() {
  if (typeof CSS !== 'undefined' && CSS.highlights) {
    CSS.highlights.delete('editor-preview-find');
    CSS.highlights.delete('editor-preview-find-active');
  }
}

/**
 * What the bar searches in rendered text (a Markdown or JSON preview): the
 * text nodes under `root`, marked with the CSS Custom Highlight API. Text in
 * scripts, styles and buttons is left out.
 */
function domTarget(root: HTMLElement): FindTarget & { clear(): void } {
  let matches: PreviewMatch[] = [];
  let active = -1;
  return {
    canReplace: () => false,
    seed() {
      const selection = window.getSelection();
      if (!selection || !selection.rangeCount || !root.contains(selection.anchorNode)) return '';
      const text = selection.toString();
      return text.includes('\n') ? '' : text;
    },
    scopeFromSelection: () => null,
    setQuery(regex) {
      clearPreviewHighlights();
      matches = [];
      active = -1;
      if (!regex) return;
      const { nodes, text } = searchedText(root);
      matches.push(...rangesOfMatches(nodes, findMatches(text, regex)));
      if (matches.length && typeof Highlight !== 'undefined') {
        CSS.highlights.set('editor-preview-find', new Highlight(...matches.map(m => m.range)));
      }
    },
    matches: () => matches,
    selection: () => (active >= 0 && matches[active] ? matches[active] : { from: 0, to: 0 }),
    activeIndex: () => active,
    reveal(match: PreviewMatch) {
      active = matches.indexOf(match);
      if (typeof Highlight !== 'undefined') CSS.highlights.set('editor-preview-find-active', new Highlight(match.range));
      const rect = match.range.getBoundingClientRect();
      const bounds = root.getBoundingClientRect();
      root.scrollBy({ top: rect.top - bounds.top - bounds.height / 2, behavior: 'instant' });
    },
    selectAll() {},
    text: () => '',
    textOf: () => '',
    replace() {},
    large: () => false,
    focus() { root.focus({ preventScroll: true }); },
    gotoLine() {},
    save() {},
    // The JSON reader draws a page of items at a time: the rest are not in the text that is searched.
    note: () => (root.querySelector('.json-reader-more') ? ' in the items shown' : ''),
    clear: clearPreviewHighlights,
  };
}

// ── The bar ─────────────────────────────────────────────────────────

/** The bar's element with its markup, put in `parent`. */
function barElement(parent: HTMLElement, mac: boolean): HTMLElement {
  const keyHint = (m: string, o: string) => (mac ? m : o);
  const bar = document.createElement('div');
  bar.className = 'terminal-search-bar cm-find-bar';
  bar.style.display = 'none';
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
    mac, bar, target, onReplaceInSource,
    input: present(bar.querySelector<HTMLTextAreaElement>('.cm-find-input'), 'find field'),
    replaceInput: present(bar.querySelector<HTMLTextAreaElement>('.cm-replace-input'), 'replace field'),
    replaceRow, toggle,
    countEl: present(bar.querySelector<HTMLElement>('.terminal-search-count'), 'count'),
    options: { matchCase: false, wholeWord: false, isRegex: false, inSelection: false, preserveCase: false },
    historyAt: { find: -1, replace: -1 },
    showReplace(show) {
      const on = show && target.canReplace();
      replaceRow.hidden = !on;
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
    const run = () => { findAll(state); if (target.matches().length) goToFrom(state, target.selection().from); };
    clearTimeout(state.inputTimer);
    // A large document is searched once the typing pauses.
    if (target.large()) state.inputTimer = setTimeout(run, 200);
    else run();
  });
  replaceInput.addEventListener('input', () => { sizeToLines(replaceInput); state.historyAt.replace = -1; });
  bar.addEventListener('keydown', (e) => onKey(state, e));
  toggle.addEventListener('click', () => {
    if (target.canReplace()) state.showReplace(!!state.replaceRow.hidden);
    else if (state.onReplaceInSource) state.onReplaceInSource();
  });
  for (const name of FIND_OPTIONS) bar.querySelectorAll<HTMLElement>(`.cm-find-opt[data-opt="${name}"]`).forEach(b => b.addEventListener('click', () => setOption(state, name)));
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
    refreshCount() { if (isOpen(state)) state.countEl.textContent = countText(state); },
    /** The rendered text was drawn again: search it again. */
    refresh() { if (isOpen(state)) findAll(state); },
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
  const parent = view.dom.parentElement as BarHost | null;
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

const findNext = (view: EditorView): boolean => { if (!view.dom.parentElement) return false; searchBarOf(view).findNext(1); return true; };
const findPrevious = (view: EditorView): boolean => { if (!view.dom.parentElement) return false; searchBarOf(view).findNext(-1); return true; };
const useSelectionForFind = (view: EditorView): boolean => { if (!view.dom.parentElement) return false; searchBarOf(view).useSelection(); return true; };
const saveCommand = (view: EditorView): boolean => { view.dom.dispatchEvent(new CustomEvent('cm-save', { bubbles: true })); return true; };

// ── Go to line (Ctrl+G) ─────────────────────────────────────────────

/** "12", "12:5" or "12,5" as { line, column }, null for anything else. */
function parseLineTarget(text: unknown): { line: number; column: number } | null {
  const m = /^\s*:?\s*(\d+)\s*(?:[:,]\s*(\d+)\s*)?$/.exec(String(text || ''));
  if (!m) return null;
  return { line: Number(m[1]), column: m[2] ? Number(m[2]) : 1 };
}

/** Puts the cursor at the typed line; says why not, and false, when it cannot. */
function gotoTypedLine(view: EditorView, typed: string, countEl: HTMLElement): boolean {
  const targetLine = parseLineTarget(typed);
  if (!targetLine || targetLine.line < 1) { countEl.textContent = 'Invalid'; return false; }
  const doc = view.state.doc;
  if (targetLine.line > doc.lines) { countEl.textContent = `Max: ${doc.lines}`; return false; }
  const line = doc.line(targetLine.line);
  const pos = line.from + Math.min(Math.max(0, targetLine.column - 1), line.length);
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
  return true;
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
  input.addEventListener('keydown', (e) => {
    const mod = mac ? e.metaKey : e.ctrlKey;
    if (e.key === 'Escape') { close(); e.preventDefault(); e.stopPropagation(); }
    else if (e.key === 'f' && mod) { openSearch(view, { replace: mac ? e.altKey : false }); e.preventDefault(); }
    else if (e.key === 's' && mod) { saveCommand(view); e.preventDefault(); }
    else if (e.key === 'Enter') {
      if (gotoTypedLine(view, input.value, countEl)) close();
      e.preventDefault();
    }
  });
  onClick(bar, '.terminal-search-close', () => close());

  return { open, close };
}

function openGotoLine(view: EditorView): boolean {
  const parent = view.dom.parentElement as BarHost | null;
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
    { key: 'Mod-f', run: view => openSearch(view), scope, preventDefault: true },
    { mac: 'Mod-Alt-f', win: 'Ctrl-h', linux: 'Ctrl-h', run: view => openSearch(view, { replace: true }), scope, preventDefault: true },
    { key: 'F3', run: findNext, shift: findPrevious, scope, preventDefault: true },
    { mac: 'Mod-g', run: findNext, shift: findPrevious, scope, preventDefault: true },
    { mac: 'Mod-e', run: useSelectionForFind, scope, preventDefault: true },
    { key: 'Ctrl-g', run: view => openGotoLine(view), scope, preventDefault: true },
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
const frameKeys = ViewPlugin.fromClass(class {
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
  destroy() { this.view.dom.removeEventListener('keydown', this.handler); }
});

/** A find bar over rendered text (a preview), in `host`: find only. */
function createPreviewFind(host: HTMLElement, root: HTMLElement, opts: { onReplaceInSource?: (() => void) | null } = {}) {
  const target = domTarget(root);
  const bar = createFindBar(host, target, opts);
  return { ...bar, clear: target.clear };
}

export {
  MATCH_LIMIT, KEY_SCOPE, editorRegExp, findMatches, nextMatchIndex, firstMatchAfter, parseLineTarget,
  searchState, setSearchQuery, findSupport, frameKeys, findKeymap, runEditorKeys,
  openSearch, closeSearch, openGotoLine, findNext, findPrevious, useSelectionForFind, saveCommand,
  createFindBar, editorTarget, domTarget, createPreviewFind, pushHistory, readHistory,
};
