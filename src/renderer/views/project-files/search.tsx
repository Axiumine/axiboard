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

import type { WindowApi } from '../../../common/ipc/types';
import { escapeHtml } from '../../ui/utils';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { activeElementInPage } from '../sidebar/owner-document';
import * as TextSearch from '../../../../shared/src/text-search';
import { PRESERVE_CASE_ICON, SICONS } from './search-icons';
import { asked } from './files-tab-state';
import { present } from '../../../common/present';
import { saidBy } from '../../../common/unknown-values';
import { replaceNotice } from './search-notice';
import { drawSearchForm } from './search-form';
import type { FormActions, FormFields } from './search-form';
import { FILES_SEARCH_DEBOUNCE_MS, FILES_SEARCH_PAGE, paintSearchSummary, searchCounts, searchMatchLine, searchOptionsOf } from './search-model';
import type { Container, SearchFile, SearchMatch, SearchOptions, SearchResults, SearchState } from './search-model';
import { paintResultList, pickResult, searchResultKey } from './search-results';
import type { ResultActions } from './search-results';
import { parentRelative } from '../files-common/paths';
import type { FilesProject } from '../files-common/paths';
import { pathBasename } from '../projects/helpers';
import { showProjectTab } from '../project-page/routing';
import { projectHelpers } from '../projects/helpers-island';
import { projectViewerEl } from '../project-page/shell-state';
import { currentFilesRoot, filesSideView, filesState as tabFilesState, filesUi as tabFilesUi, openFileInProjectEditor, projectEditors as tabProjectEditors, setFilesSideView } from './files-tab';

export const SEARCH_OPTION_KEYS: (keyof SearchState)[] = ['query', 'replace', 'matchCase', 'wholeWord', 'isRegex', 'preserveCase', 'include', 'exclude', 'includeIgnored', 'showReplace', 'showDetails'];
export { FILES_SEARCH_DEBOUNCE_MS, FILES_SEARCH_PAGE, PRESERVE_CASE_ICON, SICONS, paintSearchSummary, searchCounts, searchMatchLine, searchOptionsOf, searchResultKey };
export type { SearchFile, SearchMatch, SearchOptions, SearchState };

// --- What this view reads of the Files tab (files-tab.tsx, its old page globals), when it runs ---

interface SelectableEditor {
  selectRange?(line: number, column: number, length: number): void;
  editorView?: { dom: Element; state: { sliceDoc(from: number, to: number): string; selection: { main: { from: number; to: number } } } } | null;
}
interface ProjectEditor {
  root?: string | null;
  rel?: string | null;
  panel?: SelectableEditor | null;
}

/** The editors of the Files tab, as this view uses them. */
const projectEditors = (): { get(id: string): ProjectEditor | undefined } => tabProjectEditors;

// A method's parameter is not held to its caller's type: the project of the Files tab is the page's.
const showProject = (project: FilesProject, tab: string): void => {
  const show: { to(project: FilesProject, tab: string): void }['to'] = showProjectTab;
  show(project, tab);
};

export function filesSearchState(project: FilesProject, root: string): SearchState {
  const state = tabFilesState(project, root);
  if (!state.search) {
    const last = tabFilesUi(project).lastSearch || {};
    state.search = {
      query: '',
      replace: '',
      matchCase: false,
      wholeWord: false,
      isRegex: false,
      preserveCase: false,
      include: '',
      exclude: '',
      includeIgnored: false,
      showReplace: false,
      showDetails: false,
      ...last,
      results: null,
      error: '',
      notice: '',
      running: false,
      request: 0,
      collapsed: new Set(),
      shown: FILES_SEARCH_PAGE,
      timer: null,
    };
    // The query carried over from another folder runs here as soon as the view opens.
    state.search.pending = !!state.search.query;
  }
  return state.search;
}

export function rememberSearch(project: FilesProject, s: SearchState): void {
  const last: Partial<SearchState> = {};
  for (const key of SEARCH_OPTION_KEYS) Object.assign(last, { [key]: s[key] });
  tabFilesUi(project).lastSearch = last;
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
    'search-refresh': () => {
      void runFilesSearch(project, root, container());
    },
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
      const all = files.length && files.every((f) => s.collapsed.has(f.path));
      s.collapsed = all ? new Set() : new Set(files.map((f) => f.path));
      paintSearchResults(project, root, container());
    },
  };
}

export function searchToggleHtml(opt: string, label: string, icon: string, on: boolean): string {
  return `<button type="button" class="ws-search-opt${on ? ' on' : ''}" data-opt="${opt}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}" aria-pressed="${on}">${icon}</button>`;
}

function formActions(project: FilesProject, root: string, container: HTMLElement): FormActions {
  return {
    remember: () => {
      rememberSearch(project, filesSearchState(project, root));
    },
    run: () => {
      void runFilesSearch(project, root, container);
    },
    repaint: () => {
      paintSearchResults(project, root, container);
    },
    redraw: () => {
      renderFilesSearch(project, root, container);
    },
    replaceAll: () => {
      void replaceAllResults(project, root, container);
    },
  };
}

/** The view just asked for takes the focus: in Replace when there is a query to replace. */
function focusForm(s: SearchState, { input, replaceInput }: FormFields): void {
  if (!s.focusOnRender) return;
  s.focusOnRender = false;
  (s.showReplace && s.query ? replaceInput : input).focus();
  if (!s.showReplace || !s.query) input.select();
}

export function renderFilesSearch(project: FilesProject, root: string, container: Container): void {
  if (!container) return;
  const s = filesSearchState(project, root);
  const fields = drawSearchForm(container, s, formActions(project, root, container));
  paintSearchResults(project, root, container);
  focusForm(s, fields);
  if (s.pending) {
    s.pending = false;
    void runFilesSearch(project, root, container);
  }
}

/** The search view on screen for a root, when `container` has been replaced meanwhile. */
function liveSearchContainer(container: Container, root: string): Container {
  return container?.isConnected ? container : projectViewerEl()?.querySelector<HTMLElement>(`#ws-search[data-root="${CSS.escape(root)}"]`);
}

/** Why a search cannot run: '' for no query, the pattern's error, or null when it can. */
function refusal(s: SearchState): string | null {
  if (!s.query) return '';
  // A bad pattern is reported at once, without asking the main process.
  try {
    TextSearch.buildSearchRegExp(searchOptionsOf(s));
  } catch (err) {
    return saidBy(err);
  }
  return null;
}

function settleSearch(s: SearchState, result: SearchResults | null | undefined): void {
  s.running = false;
  s.shown = FILES_SEARCH_PAGE;
  s.results = result?.ok ? result : null;
  s.error = result?.ok ? '' : result?.error || 'The search failed.';
}

export async function runFilesSearch(project: FilesProject, root: string, container: Container): Promise<void> {
  const s = filesSearchState(project, root);
  clearTimeout(s.timer ?? undefined);
  const request = ++s.request;
  s.notice = '';
  const refused = refusal(s);
  if (refused !== null) {
    s.results = null;
    s.error = refused;
    s.running = false;
    paintSearchResults(project, root, container);
    return;
  }
  s.running = true;
  paintSearchSummary(s, container);
  const result: SearchResults | null | undefined = await asked(() => window.api.searchProjectFiles(root, searchOptionsOf(s)));
  if (request !== s.request || result?.cancelled) return;
  settleSearch(s, result);
  // Painted into whichever copy of the view is on screen now.
  const live = liveSearchContainer(container, root);
  if (live) paintSearchResults(project, root, live);
}

/** The match line as markup: the published helper; the view draws the same spans with SearchParts. */
export function searchMatchHtml(s: SearchState, match: SearchMatch): string {
  const { before, text, after, replacement } = searchMatchLine(s, match);
  const inserted = replacement ? `<ins>${escapeHtml(replacement)}</ins>` : '';
  const middle = replacement === null ? `<mark>${escapeHtml(text)}</mark>` : `<del>${escapeHtml(text)}</del>${inserted}`;
  return `<span class="ws-search-before">${escapeHtml(before)}</span>${middle}<span class="ws-search-after">${escapeHtml(after)}</span>`;
}

/** The action button as markup: the published helper; the view draws the same button with SearchParts. */
export function searchActionButton(act: string, label: string, icon: string): string {
  return `<button type="button" class="ws-ghost ws-search-act" data-act="${act}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${icon}</button>`;
}

const nameOf = (path: string): { name: string; dir: string } => ({ name: pathBasename(path), dir: parentRelative(path) });

function resultActions(project: FilesProject, root: string, container: HTMLElement): ResultActions {
  return {
    repaint: () => {
      paintSearchResults(project, root, container);
    },
    dismissFile: (file) => {
      dismissSearchFile(project, root, container, file);
    },
    dismissMatch: (file, match) => {
      dismissSearchMatch(project, root, container, { file, match });
    },
    replace: (files) => replaceSearchMatches(project, root, container, files),
    open: (file, match, row) => openSearchMatch(project, root, { file, match }, row),
  };
}

export function paintSearchResults(project: FilesProject, root: string, container: Container): void {
  if (!container) return;
  const s = filesSearchState(project, root);
  paintSearchSummary(s, container);
  const list = container.querySelector<HTMLElement>('.ws-search-results');
  if (list) paintResultList({ list, s, root, actions: resultActions(project, root, container), nameOf });
}

export async function openSearchMatch(project: FilesProject, root: string, { file, match }: { file: { path: string }; match: SearchMatch }, row?: HTMLElement | null): Promise<void> {
  pickResult(row);
  await openFileInProjectEditor(project, file.path, { root });
  const ed = projectEditors().get(project.id);
  if (ed?.root === root && ed.rel === file.path) ed.panel?.selectRange?.(match.line, match.column, match.length);
}

function dropResultFile(s: SearchState, file: SearchFile): void {
  const found = present(s.results, 'search results');
  Object.assign(found, { files: found.files?.filter((f) => f !== file) });
}

export function dismissSearchMatch(project: FilesProject, root: string, container: Container, { file, match }: { file: SearchFile; match: SearchMatch }): void {
  const s = filesSearchState(project, root);
  file.matches = file.matches.filter((m) => m !== match);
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
  const options = { ...searchOptionsOf(s), replace: s.replace, files: files.map((f) => ({ path: f.path, matches: f.matches.map(({ line, column, length, text }) => ({ line, column, length, text })) })) };
  const result = await asked(() => window.api.replaceInProjectFiles(root, options));
  if (!result?.ok) {
    alertOnTarget(result?.error || 'Could not replace.');
    return;
  }
  await runFilesSearch(project, root, container);
  s.notice = replaceNotice(result);
  const live = liveSearchContainer(container, root);
  paintSearchSummary(s, live);
}

export async function replaceAllResults(project: FilesProject, root: string, container: Container): Promise<void> {
  const s = filesSearchState(project, root);
  if (!s.showReplace) {
    s.showReplace = true;
    renderFilesSearch(project, root, container);
    return;
  }
  const files = s.results?.files || [];
  const { files: fileCount, matches } = searchCounts(s.results);
  if (!matches) return;
  const what = s.replace ? `with “${s.replace}”` : 'with nothing (they will be deleted)';
  if (!confirmOnTarget(`Replace ${matches} occurrence${matches === 1 ? '' : 's'} across ${fileCount} file${fileCount === 1 ? '' : 's'} ${what}?`)) return;
  await replaceSearchMatches(project, root, container, files);
}

/** The system the page runs on, when it says. */
function platform(): string | undefined {
  const page: { api?: Partial<WindowApi> } = window;
  return page.api?.platform;
}

const isSearchShortcut = (e: KeyboardEvent): boolean => (platform() === 'darwin' ? e.metaKey : e.ctrlKey) && e.shiftKey && !e.altKey && ['KeyF', 'KeyH', 'KeyE'].includes(e.code);

/** The Files tab on screen and its project; null when there is none. */
function shownFilesTab(): { body: HTMLElement; project: FilesProject } | null {
  const body = projectViewerEl()?.querySelector<HTMLElement>('.ws-body--files');
  if (!body?.isConnected || !body.offsetParent) return null;
  const project = projectHelpers().selectedProject();
  return project ? { body, project } : null;
}

/** The editor's selection is what to search for, as VS Code takes it, when it is on one line. */
function takeSelection(projectId: string, s: SearchState): void {
  const view = projectEditors().get(projectId)?.panel?.editorView;
  const active = activeElementInPage();
  if (!view || !active || !view.dom.contains(active)) return;
  const sel = view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
  if (sel && !sel.includes('\n')) {
    s.query = sel;
    s.pending = true;
  }
}

function openSearchView({ body, project }: { body: HTMLElement; project: FilesProject }, replace: boolean): void {
  const root = currentFilesRoot(project);
  const s = filesSearchState(project, root);
  if (replace) s.showReplace = true;
  takeSelection(project.id, s);
  s.focusOnRender = true;
  if (filesSideView(project) === 'search') {
    renderFilesSearch(project, root, body.querySelector<HTMLElement>('#ws-search'));
  } else {
    setFilesSideView(project, body, 'search');
  }
}

/**
 * ⇧⌘F / Ctrl+Shift+F opens the Search view while the Files tab is on screen,
 * ⇧⌘H / Ctrl+Shift+H with Replace, and ⇧⌘E / Ctrl+Shift+E goes back to the Explorer.
 * installProjectFilesSearch() listens to it on the document, capturing.
 */
export function onFilesSearchShortcut(e: KeyboardEvent): void {
  if (!isSearchShortcut(e)) return;
  const tab = shownFilesTab();
  if (!tab) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.code === 'KeyE') {
    setFilesSideView(tab.project, tab.body, 'explorer');
    tab.body.querySelector<HTMLElement>('#ws-files-list .ws-file-row')?.focus();
    return;
  }
  openSearchView(tab, e.code === 'KeyH');
}
