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
export const SEARCH_OPTION_KEYS: string[] = ['query', 'replace', 'matchCase', 'wholeWord', 'isRegex', 'preserveCase', 'include', 'exclude', 'includeIgnored', 'showReplace', 'showDetails'];
// Preserve Case, as the editor's find bar draws it (editor/find.mjs).
export const PRESERVE_CASE_ICON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5.6 11.5h-1.2l-.7-2H1.2l-.7 2H-.6L2 3.8h1.1zM3.4 8.4 2.5 5.6l-1 2.8zM7 3.8h2.7c1.6 0 2.4.7 2.4 1.9 0 .8-.4 1.3-1.1 1.6.9.2 1.4.9 1.4 1.8 0 1.5-1 2.4-2.7 2.4H7zm1.1 3.2h1.4c.9 0 1.4-.4 1.4-1.1s-.5-1.1-1.4-1.1H8.1zm0 3.5h1.6c1 0 1.6-.5 1.6-1.3s-.6-1.2-1.6-1.2H8.1z"/><path d="M13 13h3v1h-3z"/></svg>';

export const SICONS: Record<string, (s?: number) => string> = {
  caseSensitive: (s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="currentColor"><path d="M7.5 12.5h-1.2l-.9-2.6H2.3l-.9 2.6H.2L3.2 4h1.3zm-2.5-3.6L3.9 5.6 2.7 8.9zM14.5 12.5h-1.1v-.8c-.5.6-1 1-1.9 1-1.1 0-1.9-.7-1.9-1.8 0-1.1.8-1.8 2.3-1.9l1.5-.1v-.4c0-.7-.4-1.1-1.2-1.1-.6 0-1.1.2-1.6.6l-.5-.8c.6-.5 1.3-.8 2.2-.8 1.4 0 2.2.7 2.2 2zm-1.1-2.7-1.3.1c-.9.1-1.3.4-1.3.9 0 .6.4.9 1 .9.9 0 1.6-.6 1.6-1.4z"/></svg>`,
  wholeWord: (s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="currentColor"><path d="M0 11h1v2h14v-2h1v3H0z"/><path d="M6.8 10.5h-1v-.6c-.4.5-.9.7-1.6.7-1 0-1.6-.6-1.6-1.4 0-.9.7-1.5 2-1.6l1.2-.1v-.3c0-.6-.3-.9-1-.9-.5 0-.9.2-1.3.5l-.4-.7c.5-.4 1.1-.6 1.8-.6 1.2 0 1.9.6 1.9 1.7zm-1-2.3-1 .1c-.7.1-1.1.3-1.1.8 0 .4.3.7.8.7.8 0 1.3-.5 1.3-1.2zM9 10.5H8V3h1v3.6c.4-.5.9-.8 1.6-.8 1.2 0 2 1 2 2.4 0 1.5-.8 2.5-2.1 2.5-.6 0-1.1-.3-1.5-.8zm0-1.9c0 .7.5 1.3 1.3 1.3s1.3-.6 1.3-1.6-.4-1.6-1.2-1.6S9 7.3 9 8.1z"/></svg>`,
  regex: (s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="currentColor"><path d="M10.5 1.5h1v2.3l2-1.2.5.9-2 1.1 2 1.1-.5.9-2-1.2v2.3h-1V5.4l-2 1.2-.5-.9 2-1.1-2-1.1.5-.9 2 1.2zM2 11h3v3H2z"/></svg>`,
  replaceAll: (s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="currentColor"><path d="M11.6 2.7 10.5 1.6l.7-.7 2.3 2.3-2.3 2.3-.7-.7 1.1-1.1H9.5a2 2 0 0 0-2 2v.5h-1v-.5a3 3 0 0 1 3-3zM1 9h6v1H1zm0 2h6v1H1zm0 2h6v1H1zm8-4h6v6H9zm1 1v4h4v-4z"/></svg>`,
  replaceOne: (s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="currentColor"><path d="M11.6 2.7 10.5 1.6l.7-.7 2.3 2.3-2.3 2.3-.7-.7 1.1-1.1H9.5a2 2 0 0 0-2 2v.5h-1v-.5a3 3 0 0 1 3-3zM3 9h4v1H3zm6 0h4v5H9zm1 1v3h2v-3zM3 11h4v1H3zm0 2h4v1H3z"/></svg>`,
};

// --- What this view reads of the Files tab (files-tab.tsx, its old page globals), when it runs ---

interface SelectableEditor { selectRange?(line: number, column: number, length: number): void; editorView?: { dom: Element; state: { sliceDoc(from: number, to: number): string; selection: { main: { from: number; to: number } } } } }
interface ProjectEditor { root?: string; rel?: string; panel?: SelectableEditor }

type FilesUiState = { root?: string; view?: string; lastSearch?: Partial<SearchState> };
/** The editors of the Files tab, as this view uses them. */
const projectEditors = (): Map<string, ProjectEditor> => tabProjectEditors as unknown as Map<string, ProjectEditor>;
/** The Files tab's state of a project's root, with the search it keeps. */
function filesState(project: FilesProject, root?: string): { search?: SearchState } { return tabFilesState(project, root) as { search?: SearchState }; }
function filesUi(project: FilesProject): FilesUiState { return tabFilesUi(project) as unknown as FilesUiState; }

// --- Types ---

/** One match, as the search worker returns it. */
export interface SearchMatch { line: number; column: number; length: number; text: string; before: string; after: string }
export interface SearchFile { path: string; matches: SearchMatch[] }
/** The reply of window.api.searchProjectFiles (kept as the state's results when ok). */
export interface SearchResults { ok?: boolean; files?: SearchFile[]; limitHit?: boolean; timedOut?: boolean; cancelled?: boolean; error?: string }
/** What a root's search keeps: the form, the results and the bookkeeping of the run. */
export interface SearchState {
  query: string; replace: string; matchCase: boolean; wholeWord: boolean; isRegex: boolean; preserveCase: boolean;
  include: string; exclude: string; includeIgnored: boolean; showReplace: boolean; showDetails: boolean;
  results: SearchResults | null; error: string; notice: string; running: boolean; request: number;
  collapsed: Set<string>; shown: number; timer: ReturnType<typeof setTimeout> | null;
  pending?: boolean; focusOnRender?: boolean;
}
export interface SearchOptions { query: string; isRegex: boolean; matchCase: boolean; wholeWord: boolean; preserveCase: boolean; include: string; exclude: string; includeIgnored: boolean }
interface ReplyOfReplace { ok?: boolean; error?: string; replaced?: number; files?: number; skipped?: { path: string; reason: string }[]; timedOut?: boolean }
type Container = HTMLElement | null | undefined;
type OptionFlag = 'matchCase' | 'wholeWord' | 'isRegex' | 'preserveCase' | 'includeIgnored';

export function filesSearchState(project: FilesProject, root: string): SearchState {
  const state = filesState(project, root);
  if (!state.search) {
    const last = filesUi(project).lastSearch || {};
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
  for (const key of SEARCH_OPTION_KEYS) last[key] = s[key as keyof SearchState];
  filesUi(project).lastSearch = last as Partial<SearchState>;
}

/** Open the Search view of the Files tab (Find in Folder… gives a folder to include, Node Knowledge what to find). */
export function openFilesSearch(project: FilesProject, { root = null, include = null, replace = false, find }: { root?: string | null; include?: string | null; replace?: boolean; find?: Partial<SearchOptions> } = {}): void {
  const ui = filesUi(project);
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
  showProjectTab(project as never, 'files');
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

  const input = container.querySelector('.ws-search-input') as HTMLInputElement;
  const replaceInput = container.querySelector('.ws-replace-input') as HTMLInputElement;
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
    const el = container.querySelector(cls) as HTMLInputElement;
    el.addEventListener('input', () => { s[field] = el.value; rememberSearch(project, s); schedule(); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); schedule(0); } });
  }
  container.querySelectorAll<HTMLElement>('.ws-search-opt[data-opt]').forEach(b => { b.onclick = () => setOption(b.dataset.opt as OptionFlag); });
  (container.querySelector('.ws-search-replace-toggle') as HTMLElement).onclick = () => toggleReplace();
  (container.querySelector('.ws-search-details-toggle') as HTMLElement).onclick = () => {
    s.showDetails = !s.showDetails;
    rememberSearch(project, s);
    renderFilesSearch(project, root, container);
    if (s.showDetails) container.querySelector<HTMLElement>('.ws-search-include')?.focus();
  };
  (container.querySelector('.ws-replace-all') as HTMLElement).onclick = () => { void replaceAllResults(project, root, container); };

  // The find widget's shortcuts, in any of the fields.
  (container.querySelector('.ws-search-form') as HTMLElement).addEventListener('keydown', (e) => {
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
function liveSearchContainer(container: Container, root: string): Element | null | undefined {
  return container?.isConnected ? container : projectViewerEl()?.querySelector(`#ws-search[data-root="${CSS.escape(root)}"]`);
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
    s.error = (err as Error).message;
    s.running = false;
    paintSearchResults(project, root, container);
    return;
  }
  s.running = true;
  paintSearchSummary(s, container);
  let result: SearchResults | null | undefined;
  try { result = await window.api.searchProjectFiles(root, searchOptionsOf(s)) as SearchResults | null | undefined; } catch (err) { result = { ok: false, error: (err as Error).message }; }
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
  const live = liveSearchContainer(container, root) as Container;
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

const actOf = (e: { target: EventTarget }): string | undefined => (e.target as Element).closest<HTMLElement>('.ws-search-act')?.dataset.act;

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
  const focusedKey = list.contains(active) ? (active as HTMLElement | null)?.dataset?.key : null;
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
      chevron: collapsed ? PICONS.chevronRight!(12) : PICONS.chevronDown!(12),
      icon: fileIconHtml(name),
      replaceIcon: s.showReplace ? SICONS.replaceAll!(14) : null,
      dismissIcon: PICONS.x!(12),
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
          ...(s.showReplace ? [{ label: 'Replace All in File', icon: SICONS.replaceAll!(14), onClick: () => replaceSearchMatches(project, root, container, [{ path: file.path, matches: file.matches }]) }] : []),
          { label: 'Dismiss', icon: PICONS.x!(13), onClick: () => dismissSearchFile(project, root, container, file) },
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
        replaceIcon: s.showReplace ? SICONS.replaceOne!(14) : null,
        dismissIcon: PICONS.x!(12),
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
  if (e.key === 'ArrowDown') return move(row.nextElementSibling?.matches('[tabindex="0"]') ? row.nextElementSibling as HTMLElement : null);
  if (e.key === 'ArrowUp') {
    const prev = row.previousElementSibling as HTMLElement | null;
    if (prev) return move(prev);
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

export function dismissSearchMatch(project: FilesProject, root: string, container: Container, file: SearchFile, match: SearchMatch): void {
  const s = filesSearchState(project, root);
  file.matches = file.matches.filter(m => m !== match);
  if (!file.matches.length) (s.results as SearchResults).files = (s.results as SearchResults).files?.filter(f => f !== file);
  paintSearchResults(project, root, container);
}

export function dismissSearchFile(project: FilesProject, root: string, container: Container, file: SearchFile): void {
  const s = filesSearchState(project, root);
  (s.results as SearchResults).files = (s.results as SearchResults).files?.filter(f => f !== file);
  paintSearchResults(project, root, container);
}

export async function replaceSearchMatches(project: FilesProject, root: string, container: Container, files: SearchFile[]): Promise<void> {
  const s = filesSearchState(project, root);
  const options = { ...searchOptionsOf(s), replace: s.replace, files: files.map(f => ({ path: f.path, matches: f.matches.map(({ line, column, length, text }) => ({ line, column, length, text })) })) };
  let result: ReplyOfReplace | null | undefined;
  try { result = await window.api.replaceInProjectFiles(root, options) as ReplyOfReplace | null | undefined; } catch (err) { result = { ok: false, error: (err as Error).message }; }
  if (!result?.ok) { alertOnTarget(result?.error || 'Could not replace.'); return; }
  await runFilesSearch(project, root, container);
  s.notice = replaceNotice(result);
  const live = liveSearchContainer(container, root) as Container;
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
  const project = projectHelpers().selectedProject() as unknown as FilesProject | null | undefined;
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
