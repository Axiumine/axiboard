// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Search view (was project-files-search.js) of the Files tab, as VS Code's:
// a query with Match Case, Match Whole Word and Use Regular Expression, a
// Replace field, files to include and to exclude, and the results by file.
// A match opens in the tab's editor with its text selected; matches and files
// can be dismissed, replaced one at a time, by file, or all at once.
//
// The search runs in the main process (project-search.js, in a worker) over
// the folder of the tab's current root. Each root keeps its own search; a
// root seen for the first time starts with the query last used in the project.
//
// Depends on the Files tab (files-tab.tsx), the project page, the icons and the shared text search,
// all by import, used when called.

import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { escapeHtml } from '../../ui/utils';
import { mountIsland, unmountIsland } from '../../app/mount';
import { SearchForm, SearchResults, SummaryText } from './SearchParts';
import { noResultsText, replaceNotice } from './search-notice';
import type { MatchLine, SearchResultsView, SearchRow } from './SearchParts';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { activeElementInPage } from '../sidebar/owner-document';
import * as TextSearch from '../../../../shared/src/text-search';
import { PICONS } from '../../ui/icons';
import { PRESERVE_CASE_ICON, SICONS } from './search-icons';
import { callFailed } from './files-tab-state';
import { present } from '../../../common/present';
import { saidBy } from '../../../common/unknown-values';
import { elementOf, isFocusable } from '../../ui/event-target';
import type { ReplaceFilesAnswer, SearchFileAnswer, SearchFilesAnswer, SearchMatchAnswer } from '../../../common/ipc/types';
import type { SearchState } from './files-ui-types';
import { showContextMenu } from '../../ui/context-menu';
import { fileIconHtml } from '../../ui/file-icons';
import { FICONS } from '../files-common/icons';
import { parentRelative } from '../files-common/paths';
import type { FilesProject } from '../files-common/paths';
import { pathBasename } from '../projects/helpers';
import { projectEntryPath } from '../viewer/file-actions';
import { showProjectTab } from '../project-page/routing';
import { projectHelpers } from '../projects/helpers-island';
import { projectViewerEl } from '../project-page/shell-state';
import { currentFilesRoot, filesSideView, filesState as tabFilesState, filesUi as tabFilesUi, openFileInProjectEditor, projectEditors as tabProjectEditors, setFilesSideView } from './files-tab';

export const FILES_SEARCH_DEBOUNCE_MS = 300;
export const FILES_SEARCH_PAGE = 2500; // match rows drawn at once; "Show more" draws the next ones
export const SEARCH_OPTION_KEYS: (keyof SearchState)[] = ['query', 'replace', 'matchCase', 'wholeWord', 'isRegex', 'preserveCase', 'include', 'exclude', 'includeIgnored', 'showReplace', 'showDetails'];
export { PRESERVE_CASE_ICON, SICONS };

// --- What this view reads of the Files tab (files-tab.tsx, its old page globals), when it runs ---

interface SelectableEditor { selectRange?(line: number, column: number, length: number): void; editorView?: { dom: Element; state: { sliceDoc(from: number, to: number): string; selection: { main: { from: number; to: number } } } } | null }
interface ProjectEditor { root?: string | null; rel?: string | null; panel?: SelectableEditor | null }

/** The editors of the Files tab, as this view uses them. */
const projectEditors = (): { get(id: string): ProjectEditor | undefined } => tabProjectEditors;

// A method's parameter is not held to its caller's type: the project of the Files tab is the page's.
const showProject = (project: FilesProject, tab: string): void => { const show: { to(project: FilesProject, tab: string): void }['to'] = showProjectTab; show(project, tab); };

// --- Types ---

/** One match, as the search worker returns it. */
export type SearchMatch = SearchMatchAnswer;
export type SearchFile = SearchFileAnswer;
/** The reply of window.api.searchProjectFiles (kept as the state's results when ok). */
export type SearchResults = SearchFilesAnswer;
export type { SearchState };
export interface SearchOptions { query: string; isRegex: boolean; matchCase: boolean; wholeWord: boolean; preserveCase: boolean; include: string; exclude: string; includeIgnored: boolean }
type Container = HTMLElement | null | undefined;
type OptionFlag = 'matchCase' | 'wholeWord' | 'isRegex' | 'preserveCase' | 'includeIgnored';
const OPTION_FLAGS: readonly OptionFlag[] = ['matchCase', 'wholeWord', 'isRegex', 'preserveCase', 'includeIgnored'];

export function filesSearchState(project: FilesProject, root: string): SearchState {
  const state = tabFilesState(project, root);
  if (!state.search) {
    const last = tabFilesUi(project).lastSearch || {};
    state.search = {
      query: '', replace: '', matchCase: false, wholeWord: false, isRegex: false, preserveCase: false,
      include: '', exclude: '', includeIgnored: false, showReplace: false, showDetails: false,
      ...last,
      results: null, error: '', notice: '', running: false, request: 0,
      collapsed: new Set(), shown: FILES_SEARCH_PAGE, timer: null,
    };
    // The query carried over from another folder runs here as soon as the view opens.
    state.search.pending = !!state.search.query;
  }
  return state.search;
}

export function searchOptionsOf(s: Pick<SearchState, keyof SearchOptions>): SearchOptions {
  return { query: s.query, isRegex: s.isRegex, matchCase: s.matchCase, wholeWord: s.wholeWord, preserveCase: !!s.preserveCase, include: s.include, exclude: s.exclude, includeIgnored: s.includeIgnored };
}

export function rememberSearch(project: FilesProject, s: SearchState): void {
  const last: Record<string, unknown> = {};
  for (const key of SEARCH_OPTION_KEYS) last[key] = s[key];
  tabFilesUi(project).lastSearch = last as Partial<SearchState>;
}

/** Open the Search view of the Files tab (Find in Folder… gives a folder to include, Node Knowledge what to find). */
export function openFilesSearch(project: FilesProject, { root = null, include = null, replace = false, find }: { root?: string | null; include?: string | null; replace?: boolean; find?: Partial<SearchOptions> } = {}): void {
  const ui = tabFilesUi(project);
  if (root) ui.root = root;
  const s = filesSearchState(project, root || currentFilesRoot(project));
  Object.assign(s, find);
  if (include !== null) {
    Object.assign(s, { include, showDetails: s.showDetails || !!include });
    s.pending = !!s.query;
  }
  if (replace) s.showReplace = true;
  ui.view = 'search';
  s.focusOnRender = true;
  showProject(project, 'files');
}

export function focusFilesSearch(body: HTMLElement): void {
  const input = body.querySelector<HTMLInputElement>('.ws-search-input');
  if (!input) return;
  input.focus();
  input.select();
}

export function filesSearchHeadHandlers(project: FilesProject, root: string, body: HTMLElement): Record<string, () => void> {
  const s = filesSearchState(project, root);
  const container = () => body.querySelector<HTMLElement>('#ws-search');
  return {
    'search-refresh': () => { void runFilesSearch(project, root, container()); },
    'search-clear': () => {
      s.query = '';
      s.results = null;
      s.error = '';
      s.notice = '';
      s.request += 1;
      s.running = false;
      rememberSearch(project, s);
      renderFilesSearch(project, root, container());
      focusFilesSearch(body);
    },
    'search-collapse': () => {
      const files = s.results?.files || [];
      // Collapse all, or expand all when everything is collapsed already.
      const all = files.length && files.every(f => s.collapsed.has(f.path));
      s.collapsed = all ? new Set() : new Set(files.map(f => f.path));
      paintSearchResults(project, root, container());
    },
  };
}

export function searchToggleHtml(opt: string, label: string, icon: string, on: boolean): string {
  return `<button type="button" class="ws-search-opt${on ? ' on' : ''}" data-opt="${opt}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}" aria-pressed="${on}">${icon}</button>`;
}

/** Draws of the query form: each one is new elements. */
let searchFormDraws = 0;

function inputOf(container: HTMLElement, selector: string): HTMLInputElement {
  return present(container.querySelector<HTMLInputElement>(selector), selector);
}

export function renderFilesSearch(project: FilesProject, root: string, container: Container): void {
  if (!container) return;
  const s = filesSearchState(project, root);
  const mac = window.api.platform === 'darwin';
  const key = (m: string, o: string) => (mac ? m : o);
  // Each draw is new elements (a new key), as the template gave; the summary's and the results' roots go with the old ones.
  for (const el of container.querySelectorAll('.ws-search-summary, .ws-search-results')) unmountIsland(el, { sync: true });
  mountIsland(container, (
    <SearchForm
      key={++searchFormDraws}
      query={s.query} replace={s.replace} include={s.include} exclude={s.exclude}
      showReplace={s.showReplace} showDetails={s.showDetails}
      matchCase={s.matchCase} wholeWord={s.wholeWord} isRegex={s.isRegex} preserveCase={!!s.preserveCase} includeIgnored={s.includeIgnored}
      keys={{ matchCase: key('⌥⌘C', 'Alt+C'), wholeWord: key('⌥⌘W', 'Alt+W'), isRegex: key('⌥⌘R', 'Alt+R'), preserveCase: key('⌥⌘P', 'Alt+P'), replaceAll: key('⌥⌘↩', 'Ctrl+Alt+Enter') }}
      icons={{
        replaceToggle: s.showReplace ? PICONS.chevronDown(12) : PICONS.chevronRight(12),
        matchCase: SICONS.caseSensitive(14), wholeWord: SICONS.wholeWord(14), isRegex: SICONS.regex(14),
        preserveCase: PRESERVE_CASE_ICON, replaceAll: SICONS.replaceAll(14), details: FICONS.more(13),
      }}
    />
  ), { sync: true });

  const input = inputOf(container, '.ws-search-input');
  const replaceInput = inputOf(container, '.ws-replace-input');
  const schedule = (delay = FILES_SEARCH_DEBOUNCE_MS) => {
    clearTimeout(s.timer ?? undefined);
    s.timer = setTimeout(() => { void runFilesSearch(project, root, container); }, delay);
  };
  const setOption = (opt: OptionFlag) => {
    s[opt] = !s[opt];
    container.querySelectorAll<HTMLElement>(`.ws-search-opt[data-opt="${opt}"]`).forEach(b => { b.classList.toggle('on', s[opt]); b.setAttribute('aria-pressed', String(s[opt])); });
    rememberSearch(project, s);
    schedule(0);
  };
  const toggleReplace = (show: boolean = !s.showReplace) => {
    s.showReplace = show;
    rememberSearch(project, s);
    renderFilesSearch(project, root, container);
    container.querySelector<HTMLElement>(show ? '.ws-replace-input' : '.ws-search-input')?.focus();
  };
  input.addEventListener('input', () => { s.query = input.value; rememberSearch(project, s); schedule(); });
  replaceInput.addEventListener('input', () => { s.replace = replaceInput.value; rememberSearch(project, s); paintSearchResults(project, root, container); });
  const fields: [string, 'include' | 'exclude'][] = [['.ws-search-include', 'include'], ['.ws-search-exclude', 'exclude']];
  for (const [cls, field] of fields) {
    const el = inputOf(container, cls);
    el.addEventListener('input', () => { s[field] = el.value; rememberSearch(project, s); schedule(); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); schedule(0); } });
  }
  container.querySelectorAll<HTMLElement>('.ws-search-opt[data-opt]').forEach(b => { b.onclick = () => OPTION_FLAGS.filter(flag => flag === b.dataset.opt).forEach(setOption); });
  present(container.querySelector<HTMLElement>('.ws-search-replace-toggle'), '.ws-search-replace-toggle').onclick = () => toggleReplace();
  present(container.querySelector<HTMLElement>('.ws-search-details-toggle'), '.ws-search-details-toggle').onclick = () => {
    s.showDetails = !s.showDetails;
    rememberSearch(project, s);
    renderFilesSearch(project, root, container);
    if (s.showDetails) container.querySelector<HTMLElement>('.ws-search-include')?.focus();
  };
  present(container.querySelector<HTMLElement>('.ws-replace-all'), '.ws-replace-all').onclick = () => { void replaceAllResults(project, root, container); };

  // The find widget's shortcuts, in any of the fields.
  present(container.querySelector<HTMLElement>('.ws-search-form'), '.ws-search-form').addEventListener('keydown', (e) => {
    const mod = mac ? e.metaKey : false;
    const alt = e.altKey;
    const code = e.code;
    if (alt && (mac ? mod : !e.ctrlKey) && code === 'KeyC') { e.preventDefault(); setOption('matchCase'); return; }
    if (alt && (mac ? mod : !e.ctrlKey) && code === 'KeyW') { e.preventDefault(); setOption('wholeWord'); return; }
    if (alt && (mac ? mod : !e.ctrlKey) && code === 'KeyR') { e.preventDefault(); setOption('isRegex'); return; }
    if (alt && (mac ? mod : !e.ctrlKey) && code === 'KeyP') { e.preventDefault(); setOption('preserveCase'); return; }
    if (alt && (mac ? e.metaKey : e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); void replaceAllResults(project, root, container); return; }
    if (e.key === 'Enter' && e.target === input) { e.preventDefault(); schedule(0); return; }
    if (e.key === 'ArrowDown' && (e.target === input || e.target === replaceInput)) {
      const first = container.querySelector<HTMLElement>('.ws-search-results [tabindex="0"]');
      if (first) { e.preventDefault(); first.focus(); }
    }
  });

  paintSearchResults(project, root, container);
  if (s.focusOnRender) {
    s.focusOnRender = false;
    (s.showReplace && s.query ? replaceInput : input).focus();
    if (!s.showReplace || !s.query) input.select();
  }
  if (s.pending) {
    s.pending = false;
    void runFilesSearch(project, root, container);
  }
}

/** The search view on screen for a root, when `container` has been replaced meanwhile. */
function liveSearchContainer(container: Container, root: string): Container {
  return container?.isConnected ? container : projectViewerEl()?.querySelector<HTMLElement>(`#ws-search[data-root="${CSS.escape(root)}"]`);
}

export async function runFilesSearch(project: FilesProject, root: string, container: Container): Promise<void> {
  const s = filesSearchState(project, root);
  clearTimeout(s.timer ?? undefined);
  const request = ++s.request;
  s.notice = '';
  if (!s.query) {
    s.results = null;
    s.error = '';
    s.running = false;
    paintSearchResults(project, root, container);
    return;
  }
  // A bad pattern is reported at once, without asking the main process.
  try { TextSearch.buildSearchRegExp(searchOptionsOf(s)); } catch (err) {
    s.results = null;
    s.error = saidBy(err);
    s.running = false;
    paintSearchResults(project, root, container);
    return;
  }
  s.running = true;
  paintSearchSummary(s, container);
  let result: SearchResults | null | undefined;
  try { result = await window.api.searchProjectFiles(root, searchOptionsOf(s)); } catch (err) { result = callFailed(err); }
  if (request !== s.request || result?.cancelled) return;
  s.running = false;
  s.shown = FILES_SEARCH_PAGE;
  if (!result?.ok) {
    s.results = null;
    s.error = result?.error || 'The search failed.';
  } else {
    s.results = result;
    s.error = '';
  }
  // Painted into whichever copy of the view is on screen now.
  const live = liveSearchContainer(container, root);
  if (live) paintSearchResults(project, root, live);
}

export function searchCounts(results: SearchResults | null | undefined): { files: number; matches: number } {
  const files = results?.files || [];
  return { files: files.length, matches: files.reduce((n, f) => n + f.matches.length, 0) };
}

/** What the summary line says. */
function summaryText(s: SearchState): string {
  if (s.running) return 'Searching…';
  if (s.error) return s.error;
  if (!s.results) return s.notice || '';
  const { files, matches } = searchCounts(s.results);
  let text = matches
    ? `${matches} result${matches === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}`
    : noResultsText(s.includeIgnored);
  if (s.results.limitHit) text += s.results.timedOut ? ' — the search stopped early, narrow it to see the rest' : ' — more results than shown, narrow the search';
  if (s.notice) text = `${s.notice} ${text}`;
  return text;
}

export function paintSearchSummary(s: SearchState, container: Container): void {
  const el = container?.querySelector<HTMLElement>('.ws-search-summary');
  if (!el) return;
  el.classList.toggle('is-error', !!s.error);
  mountIsland(el, <SummaryText text={summaryText(s)} />, { sync: true });
}

/** The match line as the results show it: a little before, the match, the rest (and the replacement when Replace is showing). */
export function searchMatchLine(s: SearchState, match: SearchMatch): MatchLine {
  let before = match.before.replace(/^\s+/, '');
  if (match.before.length >= 60 && before === match.before) before = '…' + before;
  let replacement: string | null = null;
  if (s.showReplace) {
    replacement = s.replace;
    try {
      replacement = TextSearch.replacementFor(searchOptionsOf(s), match.text, s.replace, { line: match.before + match.text + match.after, column: match.before.length });
    } catch { /* the replacement shown is the text as typed */ }
  }
  return { before, text: match.text, after: match.after, replacement };
}

/** The match line as markup: the published helper; the view draws the same spans with SearchParts. */
export function searchMatchHtml(s: SearchState, match: SearchMatch): string {
  const { before, text, after, replacement } = searchMatchLine(s, match);
  const middle = replacement === null ? `<mark>${escapeHtml(text)}</mark>` : `<del>${escapeHtml(text)}</del>${replacement ? `<ins>${escapeHtml(replacement)}</ins>` : ''}`;
  return `<span class="ws-search-before">${escapeHtml(before)}</span>${middle}<span class="ws-search-after">${escapeHtml(after)}</span>`;
}

/** The action button as markup: the published helper; the view draws the same button with SearchParts. */
export function searchActionButton(act: string, label: string, icon: string): string {
  return `<button type="button" class="ws-ghost ws-search-act" data-act="${act}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${icon}</button>`;
}

const actOf = (e: { target: EventTarget }): string | undefined => present(elementOf(e.target), 'target').closest<HTMLElement>('.ws-search-act')?.dataset.act;

/** What the results element shows: its rows, the next page's button and the match picked. */
interface ResultsPaint extends SearchResultsView { selectedKey: string | null }
const results = new WeakMap<Element, ResultsPaint>();

/** The paint of a results element, kept for the picks that follow, and its rows in a React root of its own (the match picked is marked). */
function drawResults(list: HTMLElement, paint: ResultsPaint): void {
  results.set(list, paint);
  const rows = paint.rows.map(row => (row.kind === 'match' ? { ...row, selected: row.dataKey === paint.selectedKey } : row));
  mountIsland(list, <SearchResults rows={rows} more={paint.more} />, { sync: true });
}

export function paintSearchResults(project: FilesProject, root: string, container: Container): void {
  if (!container) return;
  const s = filesSearchState(project, root);
  paintSearchSummary(s, container);
  const list = container.querySelector<HTMLElement>('.ws-search-results');
  if (!list) return;
  const active = activeElementInPage();
  const focusedKey = list.contains(active) ? active?.getAttribute('data-key') : null;
  const files = s.results?.files || [];
  const rows: SearchRow[] = [];
  let drawn = 0;
  for (const file of files) {
    if (drawn >= s.shown) break;
    const collapsed = s.collapsed.has(file.path);
    const name = pathBasename(file.path);
    const dir = parentRelative(file.path);
    const dataKey = `f:${file.path}`;
    const toggle = () => {
      if (s.collapsed.has(file.path)) s.collapsed.delete(file.path); else s.collapsed.add(file.path);
      paintSearchResults(project, root, container);
      list.querySelector<HTMLElement>(`[data-key="${CSS.escape(dataKey)}"]`)?.focus();
    };
    rows.push({
      kind: 'file', dataKey, title: file.path, collapsed, name, dir, count: file.matches.length,
      chevron: collapsed ? PICONS.chevronRight(12) : PICONS.chevronDown(12),
      icon: fileIconHtml(name),
      replaceIcon: s.showReplace ? SICONS.replaceAll(14) : null,
      dismissIcon: PICONS.x(12),
      onClick: (e: ReactMouseEvent<HTMLElement>) => {
        const act = actOf(e);
        if (act === 'dismiss-file') { dismissSearchFile(project, root, container, file); return; }
        if (act === 'replace-file') { void replaceSearchMatches(project, root, container, [{ path: file.path, matches: file.matches }]); return; }
        toggle();
      },
      onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => searchResultKey(e.nativeEvent, e.currentTarget, { open: toggle, dismiss: () => dismissSearchFile(project, root, container, file), toggle }),
      onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
        e.preventDefault();
        showContextMenu([
          ...(s.showReplace ? [{ label: 'Replace All in File', icon: SICONS.replaceAll(14), onClick: () => replaceSearchMatches(project, root, container, [{ path: file.path, matches: file.matches }]) }] : []),
          { label: 'Dismiss', icon: PICONS.x(13), onClick: () => dismissSearchFile(project, root, container, file) },
          { sep: true },
          { label: 'Copy Path', onClick: () => window.api.writeClipboard(projectEntryPath(root, file.path)) },
          { label: 'Copy Relative Path', onClick: () => window.api.writeClipboard(file.path) },
        ], { x: e.clientX, y: e.clientY });
      },
    });
    if (collapsed) continue;
    for (const match of file.matches) {
      if (drawn >= s.shown) break;
      drawn += 1;
      const matchKey = `m:${file.path}:${match.line}:${match.column}`;
      const open = (item: HTMLElement) => { void openSearchMatch(project, root, file, match, item); };
      rows.push({
        kind: 'match', dataKey: matchKey, title: `${file.path}:${match.line}:${match.column + 1}`, selected: false,
        line: searchMatchLine(s, match),
        replaceIcon: s.showReplace ? SICONS.replaceOne(14) : null,
        dismissIcon: PICONS.x(12),
        onClick: (e: ReactMouseEvent<HTMLElement>) => {
          const act = actOf(e);
          if (act === 'dismiss') { dismissSearchMatch(project, root, container, file, match); return; }
          if (act === 'replace') { void replaceSearchMatches(project, root, container, [{ path: file.path, matches: [match] }]); return; }
          open(e.currentTarget);
        },
        onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => searchResultKey(e.nativeEvent, e.currentTarget, { open: () => open(e.currentTarget), dismiss: () => dismissSearchMatch(project, root, container, file, match) }),
      });
    }
  }
  const total = searchCounts(s.results).matches;
  let more: SearchResultsView['more'] = null;
  if (drawn < total && drawn >= s.shown) {
    more = {
      label: `Show ${Math.min(FILES_SEARCH_PAGE, total - drawn)} more results`,
      onClick: () => { s.shown += FILES_SEARCH_PAGE; paintSearchResults(project, root, container); },
    };
  }
  // Each paint of the results starts without a match picked, as the rows were made anew.
  drawResults(list, { rows, more, selectedKey: null });
  if (focusedKey) list.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusedKey)}"]`)?.focus();
}

export function searchResultKey(e: KeyboardEvent, row: HTMLElement, { open, dismiss, toggle }: { open: () => void; dismiss: () => void; toggle?: () => void }): void {
  const move = (el: HTMLElement | null) => { if (el) { e.preventDefault(); el.focus(); } };
  const { nextElementSibling: next, previousElementSibling: prev } = row;
  if (e.key === 'ArrowDown') return move(next?.matches('[tabindex="0"]') && isFocusable(next) ? next : null);
  if (e.key === 'ArrowUp') {
    if (prev && isFocusable(prev)) return move(prev);
    e.preventDefault();
    row.closest('.ws-search')?.querySelector<HTMLElement>('.ws-search-input')?.focus();
    return;
  }
  if (toggle && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); toggle(); return; }
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); return; }
  if (e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); dismiss(); }
}

export async function openSearchMatch(project: FilesProject, root: string, file: { path: string }, match: SearchMatch, row?: HTMLElement | null): Promise<void> {
  // The match opened is the one picked in the results.
  const list = row?.closest<HTMLElement>('.ws-search-results');
  const paint = list ? results.get(list) : undefined;
  if (list && paint && row) {
    paint.selectedKey = row.dataset.key ?? null;
    drawResults(list, paint);
  } else {
    // A row the view did not draw is only marked.
    row?.classList.add('selected');
  }
  await openFileInProjectEditor(project, file.path, { root });
  const ed = projectEditors().get(project.id);
  if (ed?.root === root && ed.rel === file.path) ed.panel?.selectRange?.(match.line, match.column, match.length);
}

function dropResultFile(s: SearchState, file: SearchFile): void {
  const found = present(s.results, 'search results');
  found.files = found.files?.filter(f => f !== file);
}

export function dismissSearchMatch(project: FilesProject, root: string, container: Container, file: SearchFile, match: SearchMatch): void {
  const s = filesSearchState(project, root);
  file.matches = file.matches.filter(m => m !== match);
  if (!file.matches.length) dropResultFile(s, file);
  paintSearchResults(project, root, container);
}

export function dismissSearchFile(project: FilesProject, root: string, container: Container, file: SearchFile): void {
  const s = filesSearchState(project, root);
  dropResultFile(s, file);
  paintSearchResults(project, root, container);
}

export async function replaceSearchMatches(project: FilesProject, root: string, container: Container, files: SearchFile[]): Promise<void> {
  const s = filesSearchState(project, root);
  const options = { ...searchOptionsOf(s), replace: s.replace, files: files.map(f => ({ path: f.path, matches: f.matches.map(({ line, column, length, text }) => ({ line, column, length, text })) })) };
  let result: ReplaceFilesAnswer | null | undefined;
  try { result = await window.api.replaceInProjectFiles(root, options); } catch (err) { result = callFailed(err); }
  if (!result?.ok) { alertOnTarget(result?.error || 'Could not replace.'); return; }
  await runFilesSearch(project, root, container);
  s.notice = replaceNotice(result);
  const live = liveSearchContainer(container, root);
  paintSearchSummary(s, live);
}

export async function replaceAllResults(project: FilesProject, root: string, container: Container): Promise<void> {
  const s = filesSearchState(project, root);
  if (!s.showReplace) { s.showReplace = true; renderFilesSearch(project, root, container); return; }
  const files = s.results?.files || [];
  const { files: fileCount, matches } = searchCounts(s.results);
  if (!matches) return;
  const what = s.replace ? `with “${s.replace}”` : 'with nothing (they will be deleted)';
  if (!confirmOnTarget(`Replace ${matches} occurrence${matches === 1 ? '' : 's'} across ${fileCount} file${fileCount === 1 ? '' : 's'} ${what}?`)) return;
  await replaceSearchMatches(project, root, container, files);
}

/**
 * ⇧⌘F / Ctrl+Shift+F opens the Search view while the Files tab is on screen,
 * ⇧⌘H / Ctrl+Shift+H with Replace, and ⇧⌘E / Ctrl+Shift+E goes back to the Explorer.
 * installProjectFilesSearch() listens to it on the document, capturing.
 */
export function onFilesSearchShortcut(e: KeyboardEvent): void {
  const mod = window.api?.platform === 'darwin' ? e.metaKey : e.ctrlKey;
  if (!mod || !e.shiftKey || e.altKey || !['KeyF', 'KeyH', 'KeyE'].includes(e.code)) return;
  const body = projectViewerEl()?.querySelector<HTMLElement>('.ws-body--files');
  if (!body?.isConnected || !body.offsetParent) return;
  const project = projectHelpers().selectedProject();
  if (!project) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.code === 'KeyE') { setFilesSideView(project, body, 'explorer'); body.querySelector<HTMLElement>('#ws-files-list .ws-file-row')?.focus(); return; }
  const root = currentFilesRoot(project);
  const s = filesSearchState(project, root);
  if (e.code === 'KeyH') s.showReplace = true;
  // The editor's selection, as VS Code takes it, when it is on one line.
  const view = projectEditors().get(project.id)?.panel?.editorView;
  const active = activeElementInPage();
  if (view && active && view.dom.contains(active)) {
    const sel = view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
    if (sel && !sel.includes('\n')) { s.query = sel; s.pending = true; }
  }
  s.focusOnRender = true;
  if (filesSideView(project) === 'search') {
    renderFilesSearch(project, root, body.querySelector<HTMLElement>('#ws-search'));
  } else {
    setFilesSideView(project, body, 'search');
  }
}
