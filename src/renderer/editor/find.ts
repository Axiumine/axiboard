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
import { EditorView, ViewPlugin, Decoration, keymap, runScopeHandlers, type ViewUpdate, type DecorationSet } from '@codemirror/view';
import { StateField, StateEffect, EditorSelection, type ChangeSpec } from '@codemirror/state';
import * as TextSearchLib from '../../../shared/src/text-search';
import type { SearchOptions, DocumentMatch } from '../../../shared/src/text-search';
import { readHistory, pushHistory } from '../ui/find/find-history';
import { FIND_OPTION_ICONS } from '../ui/find/find-icons';

/** What is searched for in an editor: the regular expression, and the ranges it is limited to (Find in Selection). */
interface SearchQuery { regex: RegExp; scope?: DocumentMatch[] | null }

/** The query in an editor's state, with the matches of its document. */
interface SearchResult extends SearchQuery { scope: DocumentMatch[] | null; matches: DocumentMatch[] }

/** A match in rendered text: its offsets in the text of the preview, and where it is in the DOM. */
interface PreviewMatch extends DocumentMatch { range: Range }

/**
 * What the bar searches: an editor (editorTarget) or a rendered preview
 * (domTarget). Methods, so that a target may take its own kind of match.
 */
interface FindTarget {
  view?: EditorView;
  canReplace(): boolean;
  seed(): string;
  scopeFromSelection(): DocumentMatch[] | null;
  setQuery(regex: RegExp | null, scope?: DocumentMatch[] | null): void;
  matches(): DocumentMatch[];
  selection(): DocumentMatch;
  activeIndex(matches: DocumentMatch[]): number;
  reveal(match: DocumentMatch): void;
  selectAll(matches: DocumentMatch[], main: number): void;
  text(): string;
  textOf(match: DocumentMatch): string;
  replace(changes: ChangeSpec, userEvent: string): void;
  large(): boolean;
  focus(): void;
  gotoLine(): void;
  save(): void;
}

/** The options of the bar's buttons. */
type FindOption = 'matchCase' | 'wholeWord' | 'isRegex' | 'inSelection' | 'preserveCase';

/** What opening the bar can be asked: replace shown, a query from the selection, the first match revealed, the focus in the bar. */
interface OpenOptions { replace?: boolean; seed?: boolean; reveal?: boolean; focus?: boolean }

/** A find bar (createFindBar). */
interface FindBar {
  open(opts?: OpenOptions): void;
  close(opts?: { focus?: boolean }): void;
  findNext(direction: number): void;
  useSelection(): void;
  isOpen(): boolean;
  bar: HTMLElement;
  refreshCount(): void;
  refresh(): void;
}

/** The go-to-line bar of an editor (createGotoLineBar). */
interface GotoLineBar { open(): void; close(opts?: { focus?: boolean }): void }

/** The element an editor sits in, which keeps its bars. */
interface BarHost extends HTMLElement { _cmSearchBar?: FindBar; _cmGotoLine?: GotoLineBar }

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

// ── The query in the editor's state ─────────────────────────────────

const setSearchQuery = StateEffect.define<SearchQuery | null>(); // { regex, scope } | null

const searchState = StateField.define<SearchResult | null>({
  create() { return null; },
  update(value, tr) {
    let query: SearchQuery | null = value ? { regex: value.regex, scope: value.scope } : null;
    let set = false;
    for (const e of tr.effects) if (e.is(setSearchQuery)) { query = e.value; set = true; }
    if (!query) return null;
    if (!set && !tr.docChanged) return value;
    // The scope follows the edits, a replaced match inside it included.
    const scope = !set && query.scope
      ? query.scope.map(r => ({ from: tr.changes.mapPos(r.from, -1), to: tr.changes.mapPos(r.to, 1) })).filter(r => r.to > r.from)
      : query.scope || null;
    return { regex: query.regex, scope, matches: findMatches(tr.state.doc.toString(), query.regex, scope) };
  },
});

const matchMark = Decoration.mark({ class: 'cm-find-match' });
const activeMark = Decoration.mark({ class: 'cm-find-match cm-find-match-active' });
const scopeMark = Decoration.mark({ class: 'cm-find-scope' });

const searchHighlighter = ViewPlugin.fromClass(class {
  declare decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = this.build(view); }
  update(update: ViewUpdate) {
    if (update.docChanged || update.selectionSet || update.viewportChanged
      || update.state.field(searchState) !== update.startState.field(searchState)) {
      this.decorations = this.build(update.view);
    }
  }
  build(view: EditorView): DecorationSet {
    const search = view.state.field(searchState);
    if (!search) return Decoration.none;
    const sel = view.state.selection.main;
    const marks = (search.scope || []).map(r => scopeMark.range(r.from, r.to));
    for (const { from, to } of view.visibleRanges) {
      for (let i = firstMatchAfter(search.matches, from); i < search.matches.length && search.matches[i].from <= to; i++) {
        const m = search.matches[i];
        marks.push((m.from === sel.from && m.to === sel.to ? activeMark : matchMark).range(m.from, m.to));
      }
    }
    return Decoration.set(marks, true);
  }
}, { decorations: v => v.decorations });

/** The matches as marks on the scrollbar, as VS Code's overview ruler. */
const matchRuler = ViewPlugin.fromClass(class {
  declare view: EditorView;
  declare dom: HTMLDivElement;
  constructor(view: EditorView) {
    this.view = view;
    this.dom = document.createElement('div');
    this.dom.className = 'cm-find-ruler';
    this.dom.setAttribute('aria-hidden', 'true');
    this.dom.style.display = 'none';
    view.dom.appendChild(this.dom);
    this.schedule();
  }
  update(update: ViewUpdate) {
    if (update.docChanged || update.geometryChanged || update.selectionSet
      || update.state.field(searchState) !== update.startState.field(searchState)) this.schedule();
  }
  schedule() {
    this.view.requestMeasure({ key: this, read: view => this.measure(view), write: rows => this.draw(rows) });
  }
  measure(view: EditorView) {
    const search = view.state.field(searchState);
    if (!search || !search.matches.length) return null;
    const scroller = view.scrollDOM;
    const height = scroller.clientHeight;
    const total = Math.max(scroller.scrollHeight, 1);
    const padding = view.documentPadding ? view.documentPadding.top : 0;
    const sel = view.state.selection.main;
    const rows = new Map<number, boolean>(); // pixel row → whether the current match is on it
    for (const m of search.matches) {
      const y = Math.min(height - 2, Math.floor((view.lineBlockAt(m.from).top + padding) / total * height));
      rows.set(y, rows.get(y) || (m.from === sel.from && m.to === sel.to));
    }
    // On the scrollbar, which has the minimap at its right when there is one.
    const right = view.dom.clientWidth - scroller.offsetLeft - scroller.offsetWidth;
    return { top: scroller.offsetTop, right, height, rows };
  }
  draw(measured: { top: number; right: number; height: number; rows: Map<number, boolean> } | null) {
    if (!measured) { this.dom.style.display = 'none'; this.dom.replaceChildren(); return; }
    this.dom.style.display = '';
    this.dom.style.top = `${measured.top}px`;
    this.dom.style.right = `${measured.right}px`;
    this.dom.style.height = `${measured.height}px`;
    const marks: HTMLDivElement[] = [];
    for (const [y, active] of measured.rows) {
      const mark = document.createElement('div');
      mark.className = active ? 'cm-find-ruler-mark active' : 'cm-find-ruler-mark';
      mark.style.top = `${y}px`;
      marks.push(mark);
    }
    this.dom.replaceChildren(...marks);
  }
  destroy() { this.dom.remove(); }
});

const searchTheme = EditorView.theme({
  '.cm-find-match': { backgroundColor: 'var(--cm-search-match, #515C6A)', borderRadius: '2px' },
  '.cm-find-match-active': { backgroundColor: 'var(--cm-search-match-selected, #EAA549)', color: 'var(--cm-find-active-foreground, #171717)', borderRadius: '2px' },
  '.cm-find-scope': { backgroundColor: 'var(--cm-selection-inactive, rgba(98, 114, 164, 0.22))' },
});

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

/**
 * What the bar searches in rendered text (a Markdown or JSON preview): the
 * text nodes under `root`, marked with the CSS Custom Highlight API. Text in
 * scripts, styles and buttons is left out.
 */
function domTarget(root: HTMLElement): FindTarget & { clear(): void } {
  let matches: PreviewMatch[] = [];
  let active = -1;
  const clear = () => {
    if (typeof CSS !== 'undefined' && CSS.highlights) {
      CSS.highlights.delete('editor-preview-find');
      CSS.highlights.delete('editor-preview-find-active');
    }
  };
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
      clear();
      matches = [];
      active = -1;
      if (!regex) return;
      const nodes: { node: Node; start: number }[] = [];
      let text = '';
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node: Node | null; (node = walker.nextNode());) {
        if (node.parentElement && node.parentElement.closest('script, style, button')) continue;
        nodes.push({ node, start: text.length });
        text += node.nodeValue!;
      }
      let first = 0;
      for (const { from, to } of findMatches(text, regex)) {
        while (first + 1 < nodes.length && nodes[first + 1].start <= from) first++;
        let last = first;
        while (last + 1 < nodes.length && nodes[last + 1].start < to) last++;
        const range = document.createRange();
        range.setStart(nodes[first].node, from - nodes[first].start);
        range.setEnd(nodes[last].node, to - nodes[last].start);
        matches.push({ from, to, range });
      }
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
    clear,
  };
}

// ── The bar ─────────────────────────────────────────────────────────

const FIND_ICONS = {
  chevronRight: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  chevronDown: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  matchCase: FIND_OPTION_ICONS.matchCase,
  wholeWord: FIND_OPTION_ICONS.wholeWord,
  regex: FIND_OPTION_ICONS.isRegex,
  inSelection: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M1 3h14v1H1zm0 9h14v1H1zM3 6h10v1H3zm0 3h7v1H3z"/><path d="M1 5.5h1v5H1zm13 0h1v5h-1z" opacity=".6"/></svg>',
  preserveCase: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M5.6 11.5h-1.2l-.7-2H1.2l-.7 2H-.6L2 3.8h1.1zM3.4 8.4 2.5 5.6l-1 2.8zM7 3.8h2.7c1.6 0 2.4.7 2.4 1.9 0 .8-.4 1.3-1.1 1.6.9.2 1.4.9 1.4 1.8 0 1.5-1 2.4-2.7 2.4H7zm1.1 3.2h1.4c.9 0 1.4-.4 1.4-1.1s-.5-1.1-1.4-1.1H8.1zm0 3.5h1.6c1 0 1.6-.5 1.6-1.3s-.6-1.2-1.6-1.2H8.1z"/><path d="M13 13h3v1h-3z"/></svg>',
  replaceOne: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11.6 2.7 10.5 1.6l.7-.7 2.3 2.3-2.3 2.3-.7-.7 1.1-1.1H9.5a2 2 0 0 0-2 2v.5h-1v-.5a3 3 0 0 1 3-3zM3 9h4v1H3zm6 0h4v5H9zm1 1v3h2v-3zM3 11h4v1H3zm0 2h4v1H3z"/></svg>',
  replaceAll: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11.6 2.7 10.5 1.6l.7-.7 2.3 2.3-2.3 2.3-.7-.7 1.1-1.1H9.5a2 2 0 0 0-2 2v.5h-1v-.5a3 3 0 0 1 3-3zM1 9h6v1H1zm0 2h6v1H1zm0 2h6v1H1zm8-4h6v6H9zm1 1v4h4v-4z"/></svg>',
};

/** The number of lines of a textarea's text, to size it (at most 5 shown). */
function sizeToLines(textarea: HTMLTextAreaElement) {
  textarea.rows = Math.min(5, Math.max(1, textarea.value.split('\n').length));
}

/** Insert a new line at the caret of a textarea, as Ctrl+Enter does in VS Code's find. */
function insertNewline(textarea: HTMLTextAreaElement) {
  const { selectionStart: start, selectionEnd: end, value } = textarea;
  textarea.value = value.slice(0, start) + '\n' + value.slice(end);
  textarea.selectionStart = textarea.selectionEnd = start + 1;
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function caretOnFirstLine(textarea: HTMLTextAreaElement) { return !textarea.value.slice(0, textarea.selectionStart).includes('\n'); }
function caretOnLastLine(textarea: HTMLTextAreaElement) { return !textarea.value.slice(textarea.selectionEnd).includes('\n'); }

/**
 * A find bar in `parent` for `target` (editorTarget or domTarget). With
 * `onReplaceInSource`, the replace toggle of a target that cannot replace
 * (a preview) asks for the source instead.
 */
function createFindBar(parent: HTMLElement, target: FindTarget, { onReplaceInSource = null }: { onReplaceInSource?: (() => void) | null } = {}): FindBar {
  const mac = isMacPlatform();
  const keyHint = (m: string, o: string) => (mac ? m : o);
  const bar = document.createElement('div');
  bar.className = 'terminal-search-bar cm-find-bar';
  bar.style.display = 'none';
  bar.innerHTML = `
    <button type="button" class="cm-find-toggle" title="Toggle Replace" aria-label="Toggle Replace" aria-expanded="false">${FIND_ICONS.chevronRight}</button>
    <div class="cm-find-rows">
      <div class="cm-find-row">
        <span class="cm-find-box">
          <textarea rows="1" wrap="off" class="terminal-search-input cm-find-input" placeholder="Find" aria-label="Find" spellcheck="false" title="Find (↑↓ for history, Ctrl+Enter for a new line)"></textarea>
          <button type="button" class="cm-find-opt" data-opt="matchCase" title="Match Case (${keyHint('⌥⌘C', 'Alt+C')})" aria-pressed="false">${FIND_ICONS.matchCase}</button>
          <button type="button" class="cm-find-opt" data-opt="wholeWord" title="Match Whole Word (${keyHint('⌥⌘W', 'Alt+W')})" aria-pressed="false">${FIND_ICONS.wholeWord}</button>
          <button type="button" class="cm-find-opt" data-opt="isRegex" title="Use Regular Expression (${keyHint('⌥⌘R', 'Alt+R')})" aria-pressed="false">${FIND_ICONS.regex}</button>
        </span>
        <span class="terminal-search-count" aria-live="polite"></span>
        <button type="button" class="terminal-search-prev" title="Previous Match (Shift+Enter, ${keyHint('⇧⌘G', 'Shift+F3')})" aria-label="Previous Match">&#x25B2;</button>
        <button type="button" class="terminal-search-next" title="Next Match (Enter, ${keyHint('⌘G', 'F3')})" aria-label="Next Match">&#x25BC;</button>
        <button type="button" class="cm-find-opt cm-find-in-selection" data-opt="inSelection" title="Find in Selection (${keyHint('⌥⌘L', 'Alt+L')})" aria-pressed="false">${FIND_ICONS.inSelection}</button>
        <button type="button" class="terminal-search-close" title="Close (Escape)" aria-label="Close">&times;</button>
      </div>
      <div class="cm-find-row cm-replace-row" hidden>
        <span class="cm-find-box">
          <textarea rows="1" wrap="off" class="terminal-search-input cm-replace-input" placeholder="Replace" aria-label="Replace" spellcheck="false" title="Replace (↑↓ for history, Ctrl+Enter for a new line)"></textarea>
          <button type="button" class="cm-find-opt" data-opt="preserveCase" title="Preserve Case (${keyHint('⌥⌘P', 'Alt+P')})" aria-pressed="false">${FIND_ICONS.preserveCase}</button>
        </span>
        <button type="button" class="cm-replace-one" title="Replace (Enter)" aria-label="Replace">${FIND_ICONS.replaceOne}</button>
        <button type="button" class="cm-replace-all" title="Replace All (${keyHint('⌘Enter', 'Ctrl+Alt+Enter')})" aria-label="Replace All">${FIND_ICONS.replaceAll}</button>
      </div>
    </div>
  `;
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  parent.appendChild(bar);

  const input = bar.querySelector<HTMLTextAreaElement>('.cm-find-input')!;
  const replaceInput = bar.querySelector<HTMLTextAreaElement>('.cm-replace-input')!;
  const replaceRow = bar.querySelector<HTMLElement>('.cm-replace-row')!;
  const toggle = bar.querySelector<HTMLElement>('.cm-find-toggle')!;
  const countEl = bar.querySelector<HTMLElement>('.terminal-search-count')!;
  const options: Record<FindOption, boolean> = { matchCase: false, wholeWord: false, isRegex: false, inSelection: false, preserveCase: false };
  const historyAt: Record<'find' | 'replace', number> = { find: -1, replace: -1 };
  let regex: RegExp | null | undefined = null;
  let scope: DocumentMatch[] | null = null;
  let inputTimer: ReturnType<typeof setTimeout> | null = null;

  const isOpen = () => bar.style.display !== 'none';
  const matches = () => target.matches();

  function buildRegex(): RegExp | null | undefined {
    if (!input.value) return null;
    try {
      countEl.title = '';
      return editorRegExp({ query: input.value, isRegex: options.isRegex, matchCase: options.matchCase, wholeWord: options.wholeWord });
    } catch (err) {
      countEl.title = (err as Error).message;
      return undefined;
    }
  }

  function countText(list = matches()) {
    if (!regex) return regex === undefined ? 'Invalid' : '';
    if (!list.length) return 'No results';
    const idx = target.activeIndex(list);
    const total = list.length >= MATCH_LIMIT ? `${MATCH_LIMIT}+` : String(list.length);
    return idx >= 0 ? `${idx + 1} of ${total}` : `${total} found`;
  }

  /** Search again for what is typed, with the options, and say how many there are. */
  function findAll() {
    clearTimeout(inputTimer as ReturnType<typeof setTimeout>);
    inputTimer = null;
    regex = buildRegex();
    bar.classList.toggle('is-invalid', regex === undefined);
    target.setQuery(regex || null, options.inSelection ? scope : null);
    countEl.textContent = countText();
  }

  function goTo(idx: number) {
    const list = matches();
    if (!list.length) { countEl.textContent = countText(list); return; }
    const i = ((idx % list.length) + list.length) % list.length;
    target.reveal(list[i]);
    countEl.textContent = countText();
  }

  function step(direction: number) {
    if (inputTimer !== null) findAll();
    const list = matches();
    if (!list.length) return;
    const sel = target.selection();
    goTo(nextMatchIndex(list, sel.from, sel.to, direction));
    pushHistory('find', input.value);
  }

  /** The first match at or after `pos` (round the end), as the bar shows when it opens or the query changes. */
  function goToFrom(pos: number) {
    const list = matches();
    if (!list.length) { countEl.textContent = countText(list); return; }
    const idx = list.findIndex(m => m.from >= pos);
    goTo(idx < 0 ? 0 : idx);
  }

  function replacementFor(match: DocumentMatch, text: string): string {
    return TextSearchLib.documentReplacement(regex!, options as unknown as SearchOptions, text, match, replaceInput.value);
  }

  function replaceOne() {
    if (!target.canReplace() || !regex) return;
    const list = matches();
    if (!list.length) return;
    const current = target.activeIndex(list);
    // The first press selects the match, as VS Code does when the cursor is elsewhere.
    if (current < 0) { goToFrom(target.selection().from); return; }
    const match = list[current];
    const insert = replacementFor(match, target.text());
    target.replace({ from: match.from, to: match.to, insert }, 'input.replace');
    pushHistory('find', input.value);
    pushHistory('replace', replaceInput.value);
    goToFrom(match.from + insert.length);
  }

  function replaceAll() {
    if (!target.canReplace() || !regex) return;
    const list = matches();
    if (!list.length) return;
    const text = target.text();
    const changes = list.map(m => ({ from: m.from, to: m.to, insert: replacementFor(m, text) }));
    target.replace(changes, 'input.replace.all');
    pushHistory('find', input.value);
    pushHistory('replace', replaceInput.value);
    countEl.textContent = `Replaced ${changes.length}`;
  }

  function selectAllMatches() {
    if (inputTimer !== null) findAll();
    const list = matches();
    if (!list.length) return;
    pushHistory('find', input.value);
    target.selectAll(list, target.activeIndex(list));
  }

  function showReplace(show: boolean) {
    const on = show && target.canReplace();
    replaceRow.hidden = !on;
    toggle.innerHTML = on ? FIND_ICONS.chevronDown : FIND_ICONS.chevronRight;
    toggle.setAttribute('aria-expanded', String(on));
    bar.classList.toggle('has-replace', on);
  }

  function setOption(opt: FindOption, value = !options[opt]) {
    options[opt] = value;
    const button = bar.querySelector<HTMLElement>(`.cm-find-opt[data-opt="${opt}"]`);
    if (button) {
      button.classList.toggle('on', value);
      button.setAttribute('aria-pressed', String(value));
    }
    if (opt === 'preserveCase') return;
    if (opt === 'inSelection') scope = value ? target.scopeFromSelection() : null;
    findAll();
    if (opt !== 'inSelection' && matches().length) goToFrom(target.selection().from);
  }

  /**
   * Show the bar: with what is selected (or the word at the cursor) as what
   * to find when `seed`, on the first match from the cursor when `reveal`,
   * the focus in its field when `focus`.
   */
  function open({ replace = false, seed = true, reveal = true, focus = true }: OpenOptions = {}) {
    const canReplace = target.canReplace();
    toggle.style.display = canReplace || onReplaceInSource ? '' : 'none';
    bar.querySelector<HTMLElement>('.cm-find-in-selection')!.style.display = target.scopeFromSelection() ? '' : 'none';
    const wasOpen = isOpen();
    bar.style.display = 'flex';
    if (replace) showReplace(true);
    if (!wasOpen && options.inSelection) setOption('inSelection', false);
    const seeded = seed ? target.seed() : '';
    if (seeded) input.value = seeded;
    sizeToLines(input);
    historyAt.find = -1;
    findAll();
    if (reveal && matches().length) goToFrom(target.selection().from);
    if (!focus) return;
    const field = replace && input.value && canReplace ? replaceInput : input;
    field.focus();
    field.select();
  }

  function close({ focus = true }: { focus?: boolean } = {}) {
    if (!isOpen()) return;
    pushHistory('find', input.value);
    clearTimeout(inputTimer as ReturnType<typeof setTimeout>);
    inputTimer = null;
    bar.style.display = 'none';
    regex = null;
    target.setQuery(null);
    countEl.textContent = '';
    if (focus) target.focus();
  }

  /** Next or previous match from the editor's keys: the bar opens again with what was last searched. */
  function findNext(direction: number) {
    if (!input.value) { open(); return; }
    if (!isOpen()) open({ seed: false, reveal: false, focus: false });
    step(direction);
  }

  /** Cmd+E: the selection (or the word at the cursor) becomes what to find, without opening the bar. */
  function useSelection() {
    const seeded = target.seed();
    if (!seeded) return;
    input.value = seeded;
    sizeToLines(input);
    if (isOpen()) findAll();
  }

  /** Up and Down in a field: the earlier and later entries of its history. */
  function browseHistory(field: HTMLTextAreaElement, kind: 'find' | 'replace', direction: number) {
    const list = readHistory(kind);
    if (!list.length) return false;
    let at = historyAt[kind];
    if (at < 0) at = list.length;
    at = Math.max(0, Math.min(list.length, at + direction));
    historyAt[kind] = at;
    field.value = at === list.length ? '' : list[at];
    sizeToLines(field);
    field.selectionStart = field.selectionEnd = field.value.length;
    if (field === input) findAll();
    return true;
  }

  function onKey(e: KeyboardEvent) {
    const mod = mac ? e.metaKey : e.ctrlKey;
    const optKey = mac ? (e.altKey && e.metaKey && !e.ctrlKey) : (e.altKey && !e.ctrlKey && !e.metaKey);
    const field = (e.target === input || e.target === replaceInput ? e.target : null) as HTMLTextAreaElement | null;
    if (e.key === 'Escape') { close(); e.preventDefault(); e.stopPropagation(); return; }
    if (optKey && e.code === 'KeyC') { setOption('matchCase'); e.preventDefault(); return; }
    if (optKey && e.code === 'KeyW') { setOption('wholeWord'); e.preventDefault(); return; }
    if (optKey && e.code === 'KeyR') { setOption('isRegex'); e.preventDefault(); return; }
    if (optKey && e.code === 'KeyL' && target.scopeFromSelection()) { setOption('inSelection'); e.preventDefault(); return; }
    if (optKey && e.code === 'KeyP' && target.canReplace()) { setOption('preserveCase'); e.preventDefault(); return; }
    if (e.key === 'g' && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { target.gotoLine(); e.preventDefault(); return; }
    if (e.key === 's' && mod && !e.shiftKey && !e.altKey) { target.save(); e.preventDefault(); return; }
    if (mac && e.metaKey && !e.ctrlKey && !e.altKey && e.code === 'KeyG') { step(e.shiftKey ? -1 : 1); e.preventDefault(); return; }
    if (e.key === 'F3') { step(e.shiftKey ? -1 : 1); e.preventDefault(); return; }
    if ((mac ? (e.key === 'f' || e.code === 'KeyF') && e.metaKey && e.altKey : e.key === 'h' && e.ctrlKey && !e.altKey)) {
      if (target.canReplace()) { showReplace(true); replaceInput.focus(); replaceInput.select(); } else if (onReplaceInSource) onReplaceInSource();
      e.preventDefault();
      return;
    }
    if (e.key === 'f' && mod && !e.altKey) { input.focus(); input.select(); e.preventDefault(); return; }
    if (field && e.key === 'Enter' && e.ctrlKey && !e.altKey && !e.metaKey) { insertNewline(field); e.preventDefault(); return; }
    if (field === replaceInput && e.key === 'Enter' && (mac ? e.metaKey : (e.ctrlKey && e.altKey))) { replaceAll(); e.preventDefault(); return; }
    if (field === replaceInput && e.key === 'Enter' && !e.shiftKey && !e.altKey) { replaceOne(); e.preventDefault(); return; }
    if (field === input && e.key === 'Enter' && e.altKey) { selectAllMatches(); e.preventDefault(); return; }
    if (field && e.key === 'ArrowUp' && !e.shiftKey && caretOnFirstLine(field)) {
      if (browseHistory(field, field === input ? 'find' : 'replace', -1)) e.preventDefault();
      return;
    }
    if (field && e.key === 'ArrowDown' && !e.shiftKey && caretOnLastLine(field)) {
      if (browseHistory(field, field === input ? 'find' : 'replace', 1)) e.preventDefault();
      return;
    }
    if (field === input && e.key === 'Enter') { step(e.shiftKey ? -1 : 1); e.preventDefault(); return; }
    // Only Ctrl+Enter puts a new line in a field.
    if (field && e.key === 'Enter') e.preventDefault();
  }

  input.addEventListener('input', () => {
    sizeToLines(input);
    historyAt.find = -1;
    const run = () => { findAll(); if (matches().length) goToFrom(target.selection().from); };
    clearTimeout(inputTimer as ReturnType<typeof setTimeout>);
    // A large document is searched once the typing pauses.
    if (target.large()) inputTimer = setTimeout(run, 200);
    else run();
  });
  replaceInput.addEventListener('input', () => { sizeToLines(replaceInput); historyAt.replace = -1; });
  bar.addEventListener('keydown', onKey);
  toggle.addEventListener('click', () => {
    if (target.canReplace()) showReplace(replaceRow.hidden as boolean);
    else if (onReplaceInSource) onReplaceInSource();
  });
  bar.querySelectorAll<HTMLElement>('.cm-find-opt').forEach(b => b.addEventListener('click', () => setOption(b.dataset.opt as FindOption)));
  bar.querySelector('.terminal-search-next')!.addEventListener('click', () => step(1));
  bar.querySelector('.terminal-search-prev')!.addEventListener('click', () => step(-1));
  bar.querySelector('.terminal-search-close')!.addEventListener('click', () => close());
  bar.querySelector('.cm-replace-one')!.addEventListener('click', replaceOne);
  bar.querySelector('.cm-replace-all')!.addEventListener('click', replaceAll);

  return {
    open, close, findNext, useSelection, isOpen, bar,
    /** The editor's text changed: the count follows (the matches are already the state's). */
    refreshCount() { if (isOpen()) countEl.textContent = countText(); },
    /** The rendered text was drawn again: search it again. */
    refresh() { if (isOpen()) findAll(); },
  };
}

// ── The bars of an editor ───────────────────────────────────────────
// Kept on the editor's parent element (as _cmSearchBar and _cmGotoLine), so
// that a panel that creates a new editor in the same element clears them.

function searchBarOf(view: EditorView): FindBar {
  const parent = view.dom.parentElement as BarHost;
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

  const input = bar.querySelector<HTMLInputElement>('.terminal-search-input')!;
  const countEl = bar.querySelector<HTMLElement>('.terminal-search-count')!;

  function goTo() {
    const targetLine = parseLineTarget(input.value);
    if (!targetLine || targetLine.line < 1) { countEl.textContent = 'Invalid'; return; }
    const doc = view.state.doc;
    if (targetLine.line > doc.lines) { countEl.textContent = `Max: ${doc.lines}`; return; }
    const line = doc.line(targetLine.line);
    const pos = line.from + Math.min(Math.max(0, targetLine.column - 1), line.length);
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    close();
  }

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
    else if (e.key === 'Enter') { goTo(); e.preventDefault(); }
  });
  bar.querySelector('.terminal-search-close')!.addEventListener('click', () => close());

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
  createFindBar, editorTarget, createPreviewFind, pushHistory, readHistory,
};
