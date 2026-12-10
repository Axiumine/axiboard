// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Search view of the project Files tab (search.ts): the
// form, the debounce, the results by file, the filters and options, the
// keyboard, Replace, opening a result and every window.api call, plus the pure
// helpers as input -> output tables. The legacy outputs are the goldens in
// testing/golden/r13a/__goldens__/search-*.json: the TS module must give them again.
// Run: npx vitest run src/renderer/views/project-files/search
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { escapeAttr, escapeHtml } from '../../ui/utils';
import * as TextSearch from '../../../../shared/src/text-search';
import * as search from './search';
import { PROJECT_FILES_SEARCH_GLOBALS, PROJECT_FILES_SEARCH_VALUES, installProjectFilesSearch as publishSearchNames } from '../../../../testing/page-names/views/project-files/search-island';
import { installProjectFilesSearch } from './search-island';

// R23e: the view imports what it read as page globals; the world's stand-ins on window stand for them.
vi.mock('./files-tab', async () => {
  const { callsToWindow, valuesFromWindow } = await import('../../../../testing/window-forward');
  return valuesFromWindow(callsToWindow(['filesState', 'filesUi', 'currentFilesRoot', 'filesSideView', 'setFilesSideView', 'openFileInProjectEditor']), ['projectEditors']);
});
vi.mock('../../ui/icons', async (a) => (await import('../../../../testing/window-forward')).valuesFromWindow({ ...(await a()) as object }, ['PICONS']));
vi.mock('../files-common/icons', async (a) => (await import('../../../../testing/window-forward')).valuesFromWindow({ ...(await a()) as object }, ['FICONS']));
vi.mock('../../ui/context-menu', async (a) => ({ ...(await a()) as object, ...(await import('../../../../testing/window-forward')).callsToWindow(['showContextMenu']) }));
vi.mock('../../../../shared/src/file-icons', async (a) => ({ ...(await a()) as object, ...(await import('../../../../testing/window-forward')).callsToWindow(['fileIconHtml']) }));
vi.mock('../files-common/paths', async (a) => ({ ...(await a()) as object, ...(await import('../../../../testing/window-forward')).callsToWindow(['parentRelative']) }));
vi.mock('../projects/helpers', async (a) => ({ ...(await a()) as object, ...(await import('../../../../testing/window-forward')).callsToWindow(['pathBasename']) }));
vi.mock('../viewer/file-actions', async (a) => ({ ...(await a()) as object, ...(await import('../../../../testing/window-forward')).callsToWindow(['projectEntryPath']) }));
vi.mock('../project-page/routing', async (a) => ({ ...(await a()) as object, ...(await import('../../../../testing/window-forward')).callsToWindow(['showProjectTab']) }));
vi.mock('../project-page/shell-state', async (a) => ({ ...(await a()) as object, projectViewerEl: () => ((window as unknown as Record<string, unknown>).projectViewer as HTMLElement | null | undefined) ?? null }));
vi.mock('../projects/helpers-island', async (a) => (await import('../../../../testing/window-forward')).projectHelpersFromWindow(await a() as Record<string, unknown>));

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const golden = require('../../../../testing/golden/index.js');

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r13a/__goldens__');

type Fn = (...args: never[]) => unknown;
type Target = Record<string, Fn> & { SICONS: Record<string, (size?: number) => string>; PRESERVE_CASE_ICON: string; FILES_SEARCH_PAGE: number; FILES_SEARCH_DEBOUNCE_MS: number; SEARCH_OPTION_KEYS: string[] };
type Json = Record<string, unknown>;
const w = window as unknown as Record<string, unknown>;

// --- Helpers ---

let calls: unknown[][] = [];
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value === undefined ? null : value)) as T;
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const tick = async (ms: number) => { vi.advanceTimersByTime(ms); await flush(); };
const norm = (node: Node | null) => (node ? golden.normalizeHtml(node, { inner: true }) as string : null);
const normHtml = (html: string) => (html ? golden.normalizeHtml(html) as string : '');
const call = (m: Target, name: string, ...args: unknown[]) => (m[name] as unknown as (...a: unknown[]) => unknown)(...args);

// --- The page around the view: stand-ins for what other files give it (they record) ---

interface Project { id: string; root: string; name?: string }
const uiStore = new Map<string, Json>();
let menus: { label?: string; onClick?: () => unknown }[][] = [];
let apiAnswers: Record<string, (...args: unknown[]) => unknown> = {};
let confirmAnswer = true;
let sideViews = new Map<string, string>();

function filesUi(project: Project): Json {
  let ui = uiStore.get(project.id);
  if (!ui) { ui = { root: project.root, roots: new Map<string, Json>() }; uiStore.set(project.id, ui); }
  return ui;
}
function currentFilesRoot(project: Project): string { return filesUi(project).root as string; }
function filesState(project: Project, root: string = currentFilesRoot(project)): Json {
  const roots = filesUi(project).roots as Map<string, Json>;
  let state = roots.get(root);
  if (!state) { state = { root, expanded: new Set(), selected: null }; roots.set(root, state); }
  return state;
}
const editors = new Map<string, unknown>();

function setPage(opts: { platform?: string } = {}) {
  const project: Project = { id: 'p1', root: '/work/shop', name: 'shop' };
  w.escapeHtml = escapeHtml;
  w.escapeAttr = escapeAttr;
  w.pathBasename = (p: string) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
  w.parentRelative = (rel: string) => { const i = Math.max(rel.lastIndexOf('/'), rel.lastIndexOf('\\')); return i < 0 ? '' : rel.slice(0, i); };
  w.filesUi = filesUi;
  w.currentFilesRoot = currentFilesRoot;
  w.filesState = filesState;
  w.projectEntryPath = (root: string, rel = '') => root.replace(/[\\/]$/, '') + (rel ? '/' + rel : '');
  w.selectedProject = () => project;
  w.showProjectTab = (p: Project, tab: string) => { calls.push(['showProjectTab', p.id, tab]); };
  w.showContextMenu = (items: { label?: string; icon?: string; sep?: boolean; onClick?: () => unknown }[], at: unknown) => {
    menus.push(items.filter(i => !i.sep));
    calls.push(['showContextMenu', items.map(i => (i.sep ? { sep: true } : { label: i.label, icon: i.icon || null })), at]);
  };
  w.fileIconHtml = (name: string) => `<i class="fi" data-name="${escapeAttr(name)}"></i>`;
  w.PICONS = new Proxy({}, { get: (_t, name) => (size?: number) => `<i class="pi pi-${String(name)}" data-size="${size}"></i>` });
  w.FICONS = new Proxy({}, { get: (_t, name) => (size?: number) => `<i class="fic fic-${String(name)}" data-size="${size}"></i>` });
  w.projectEditors = editors;
  w.openFileInProjectEditor = async (p: Project, rel: string, o: unknown) => { calls.push(['openFileInProjectEditor', p.id, rel, clone(o)]); };
  w.setFilesSideView = (p: Project, body: HTMLElement, view: string) => {
    calls.push(['setFilesSideView', p.id, view]);
    const changed = (sideViews.get(p.id) || 'explorer') !== view;
    sideViews.set(p.id, view);
    return changed;
  };
  w.filesSideView = (p: Project) => sideViews.get(p.id) || 'explorer';
  w.TextSearch = TextSearch;
  w.confirm = (message: string) => { calls.push(['confirm', message]); return confirmAnswer; };
  w.alert = (message: string) => { calls.push(['alert', message]); };
  if (!(globalThis as { CSS?: { escape?: unknown } }).CSS?.escape) {
    Reflect.set(globalThis, 'CSS', { escape: (s: string) => String(s).replace(/[^a-zA-Z0-9_ -￿-]/g, ch => `\\${ch}`) });
  }
  const api: Record<string, unknown> = { platform: opts.platform || 'linux' };
  for (const name of ['searchProjectFiles', 'replaceInProjectFiles', 'writeClipboard']) {
    api[name] = (...args: unknown[]) => {
      calls.push([name, ...clone(args)]);
      const answer = apiAnswers[name];
      const value = answer ? answer(...args) : name === 'searchProjectFiles' ? SEARCH_RESULT() : { ok: true };
      return value instanceof Promise ? value : Promise.resolve(value);
    };
  }
  w.api = api;
  return project;
}

/** The Files tab around the view: #project-viewer > .ws-body--files > #ws-search. */
function mountView(project: Project) {
  document.body.innerHTML = `<div id="project-viewer"><div class="ws-body ws-body--files"><div id="ws-search" class="ws-search" data-root="${project.root}"></div><div id="ws-files-list"><div class="ws-file-row" tabindex="0"></div></div></div></div>`;
  const viewer = document.getElementById('project-viewer') as HTMLElement;
  w.projectViewer = viewer;
  const body = viewer.querySelector('.ws-body--files') as HTMLElement;
  Object.defineProperty(body, 'offsetParent', { value: viewer, configurable: true });
  return { viewer, body, container: viewer.querySelector('#ws-search') as HTMLElement };
}

// --- Fixtures ---

const M = (line: number, column: number, text: string, before: string, after: string) => ({ line, column, length: text.length, text, before, after });
const SEARCH_RESULT = () => clone({
  ok: true,
  files: [
    { path: 'src/app.ts', matches: [M(3, 12, 'Hello', '  const x = ', ' world;'), M(9, 4, 'Hello', 'a'.repeat(60), ' there <b>'), M(12, 0, 'Hello', '        ', '')] },
    { path: 'README.md', matches: [M(1, 2, 'Hello', '# ', ', "shop" & more')] },
    { path: 'docs/guide <x>.md', matches: [M(5, 0, 'Hello', '', ' again'), M(7, 3, 'Hello', 'say ', ' to all')] },
  ],
});
const QUERY = { query: 'Hello', replace: 'Bye <b>', matchCase: true, wholeWord: false, isRegex: false, preserveCase: false, include: 'src/**, *.md', exclude: 'dist "x"', showReplace: true, showDetails: true };
const deferred = () => { let resolve!: (value: unknown) => void; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

function key(el: Element | Document, k: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(event);
  return event.defaultPrevented;
}
function type(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
const focusOf = () => {
  const a = document.activeElement as HTMLElement | null;
  return a && a !== document.body ? { tag: a.tagName, cls: a.className, key: a.dataset.key || null } : null;
};

describe('Project Files search goldens', () => {
  let target: Target;

  beforeAll(() => {
    setPage();
    installProjectFilesSearch();
    publishSearchNames();
    target = search as unknown as Target;
  });
  afterAll(() => {
    document.removeEventListener('keydown', search.onFilesSearchShortcut, true);
    for (const name of [...PROJECT_FILES_SEARCH_GLOBALS, ...PROJECT_FILES_SEARCH_VALUES]) Reflect.deleteProperty(window, name);
    document.body.innerHTML = '';
  });
  beforeEach(() => {
    vi.useFakeTimers();
    calls = [];
    menus = [];
    apiAnswers = {};
    confirmAnswer = true;
    sideViews = new Map();
    uiStore.clear();
    editors.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const skip = !!golden.missingDeps();
  const t = (name: string, run: (m: Target) => unknown | Promise<unknown>, page: Parameters<typeof setPage>[0] = {}) => test.skipIf(skip)(name, async () => {
    const project = setPage(page);
    void project;
    const value = clone(await run(target));
    golden.matchGolden(`search-${name}`, value, { dir: GOLDENS });
    expect(value).toBeTruthy();
  });

  /** A page with the view drawn for the project's current root. */
  const open = (m: Target, state: Json = {}, page: Parameters<typeof setPage>[0] = {}) => {
    const project = setPage(page);
    const scene = mountView(project);
    const s = call(m, 'filesSearchState', project, project.root) as Json;
    Object.assign(s, state);
    return { project, ...scene, s, root: project.root };
  };
  const snap = (label: string, container: Node | null, extra: Json = {}) => {
    const entry = { label, html: norm(container), focus: focusOf(), calls: clone(calls), ...extra };
    calls = [];
    return entry;
  };

  // ---------------------------------------------------------------- helpers

  t('helpers-tables', (m) => {
    const out: Json = {};
    out.constants = { debounce: m.FILES_SEARCH_DEBOUNCE_MS, page: m.FILES_SEARCH_PAGE, keys: m.SEARCH_OPTION_KEYS };
    out.icons = Object.fromEntries(Object.entries(m.SICONS).map(([name, make]) => [name, [make(), make(20)]]));
    out.preserveCaseIcon = m.PRESERVE_CASE_ICON;
    out.options = [
      { query: 'q', isRegex: true, matchCase: true, wholeWord: true, preserveCase: true, include: 'i', exclude: 'e', replace: 'ignored', results: [1] },
      { query: '' }, { query: 'a', preserveCase: 0 }, {},
    ].map(s => call(m, 'searchOptionsOf', s));
    out.counts = [undefined, null, {}, { files: [] }, SEARCH_RESULT(), { files: [{ matches: [] }, { matches: [1, 2, 3] }] }].map(r => call(m, 'searchCounts', r));
    out.toggle = [
      call(m, 'searchToggleHtml', 'matchCase', 'Match "Case" <x>', '<i>icon</i>', true), call(m, 'searchToggleHtml', 'wholeWord', 'Whole', 'W', false),
    ].map(h => normHtml(h as string));
    out.action = [call(m, 'searchActionButton', 'dismiss', 'Dismiss', '<i>x</i>'), call(m, 'searchActionButton', 'replace-file', 'Replace "All" <in> File', 'R')].map(h => normHtml(h as string));
    setPage();
    const base = { replace: '', showReplace: false, query: 'Hello', isRegex: false, matchCase: false, wholeWord: false, preserveCase: false };
    const matches = [
      M(1, 4, 'Hello', '    pad ', ' w'), M(1, 0, 'Hello', '', ''), M(2, 10, '<b>', 'x'.repeat(60), '<i>'), M(2, 10, 'a', 'x'.repeat(59), 'b'),
      M(3, 8, 'Hello', ' '.repeat(60), ' & "q"'), M(3, 0, 'hello', '  \t', ' after'),
    ];
    out.matchPlain = matches.map(match => call(m, 'searchMatchHtml', base, match));
    out.matchReplaceEmpty = matches.slice(0, 2).map(match => call(m, 'searchMatchHtml', { ...base, showReplace: true }, match));
    out.matchReplace = matches.map(match => call(m, 'searchMatchHtml', { ...base, showReplace: true, replace: 'Bye <1>' }, match));
    out.matchReplaceCase = [M(1, 0, 'HELLO', '', ' x'), M(1, 0, 'hello', '', ''), M(1, 0, 'Hello', '', '')].map(match => call(m, 'searchMatchHtml', { ...base, showReplace: true, replace: 'bye', preserveCase: true }, match));
    out.matchReplaceRegex = [M(1, 0, 'ab12', '', ''), M(1, 0, 'zz', '', '')].map(match => call(m, 'searchMatchHtml', { ...base, showReplace: true, isRegex: true, query: '([a-z]+)(\\d+)', replace: '$2-$1' }, match));
    out.matchReplaceBadRegex = call(m, 'searchMatchHtml', { ...base, showReplace: true, isRegex: true, query: '(', replace: 'kept <as is>' }, M(1, 0, 'x', '', ''));
    return out;
  });

  t('state-and-remember', (m) => {
    const project = setPage();
    const out: Json = {};
    const first = call(m, 'filesSearchState', project, '/work/shop') as Json;
    out.first = { ...first, collapsed: [...(first.collapsed as Set<string>)], timer: first.timer };
    out.same = call(m, 'filesSearchState', project, '/work/shop') === first;
    Object.assign(first, QUERY, { results: { files: [] }, error: 'x', notice: 'n' });
    call(m, 'rememberSearch', project, first);
    out.lastSearch = clone(filesUi(project).lastSearch);
    const other = call(m, 'filesSearchState', project, '/work/api') as Json;
    out.carried = { ...other, collapsed: [...(other.collapsed as Set<string>)] };
    out.otherIsNew = other !== first;
    const empty = { id: 'p2', root: '/e' };
    const fresh = call(m, 'filesSearchState', empty, '/e') as Json;
    out.freshPending = fresh.pending;
    const second = { id: 'p3', root: '/f' };
    call(m, 'rememberSearch', second, { query: '', replace: 'r', zzz: 1 });
    out.partial = clone(filesUi(second).lastSearch);
    return out;
  });

  // ---------------------------------------------------------------- render

  t('render-form-linux', (m) => {
    const { container, s, project, root } = open(m, {}, { platform: 'linux' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    log.push(snap('default', container));
    Object.assign(s, QUERY);
    call(m, 'renderFilesSearch', project, root, container);
    log.push(snap('filled', container, { inputs: [...container.querySelectorAll('input')].map(i => [i.className, i.value]) }));
    call(m, 'renderFilesSearch', project, root, null);
    log.push({ nullContainer: true, calls: clone(calls) });
    return log;
  });

  t('render-form-mac', (m) => {
    const { container, s, project, root } = open(m, { showReplace: true, showDetails: false, preserveCase: true, isRegex: true }, { platform: 'darwin' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    log.push(snap('mac', container));
    s.showDetails = true;
    call(m, 'renderFilesSearch', project, root, container);
    log.push(snap('mac-details', container));
    return log;
  }, { platform: 'darwin' });

  t('open-and-focus', (m) => {
    const project = setPage();
    const { container, body } = mountView(project);
    void container;
    const log: unknown[] = [];
    call(m, 'openFilesSearch', project);
    const ui = filesUi(project);
    const s = call(m, 'filesSearchState', project, project.root) as Json;
    log.push({ step: 'open', view: ui.view, root: ui.root, focusOnRender: s.focusOnRender, pending: s.pending, include: s.include, showDetails: s.showDetails, showReplace: s.showReplace, calls: clone(calls) });
    calls = [];
    call(m, 'renderFilesSearch', project, project.root, body.querySelector('#ws-search'));
    log.push(snap('rendered', body.querySelector('#ws-search'), { focusOnRender: s.focusOnRender }));
    call(m, 'focusFilesSearch', body);
    log.push({ step: 'focus', focus: focusOf(), selection: [(document.activeElement as HTMLInputElement).selectionStart, (document.activeElement as HTMLInputElement).selectionEnd] });
    call(m, 'focusFilesSearch', document.createElement('div'));
    // Find in Folder: another root, an include, the replace field.
    call(m, 'openFilesSearch', project, { root: '/work/api', include: 'src/lib', replace: true });
    const api = call(m, 'filesSearchState', project, '/work/api') as Json;
    log.push({ step: 'find-in-folder', view: ui.view, root: ui.root, include: api.include, showDetails: api.showDetails, showReplace: api.showReplace, pending: api.pending, focusOnRender: api.focusOnRender, calls: clone(calls) });
    calls = [];
    // An empty include clears it and keeps the details as they were.
    call(m, 'openFilesSearch', project, { root: '/work/api', include: '' });
    log.push({ step: 'empty-include', include: api.include, showDetails: api.showDetails });
    // A query carried over runs when the view opens.
    Object.assign(api, { query: 'Hello' });
    call(m, 'rememberSearch', project, api);
    call(m, 'openFilesSearch', project, { root: '/work/lib' });
    const lib = call(m, 'filesSearchState', project, '/work/lib') as Json;
    log.push({ step: 'carried', query: lib.query, pending: lib.pending, include: lib.include });
    call(m, 'openFilesSearch', project, { include: 'x' });
    log.push({ step: 'include-with-query', include: (call(m, 'filesSearchState', project, '/work/lib') as Json).include, pending: (call(m, 'filesSearchState', project, '/work/lib') as Json).pending });
    return log;
  });

  // ---------------------------------------------------------------- search

  t('type-debounce-and-results', async (m) => {
    const { container, project, root, s } = open(m);
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    const input = container.querySelector('.ws-search-input') as HTMLInputElement;
    type(input, 'H');
    await tick(200);
    type(input, 'Hello');
    log.push(snap('typed', container, { query: s.query, remembered: clone(filesUi(project).lastSearch) }));
    await tick(299);
    log.push(snap('before-debounce', container, { running: s.running }));
    await tick(1);
    log.push(snap('after-debounce', container, { running: s.running }));
    await flush();
    log.push(snap('results', container, { running: s.running, shown: s.shown }));
    // Enter in the box searches at once.
    calls = [];
    key(input, 'Enter');
    await tick(0);
    log.push(snap('enter', container));
    // Clearing the box searches nothing and shows nothing.
    type(input, '');
    await tick(300);
    log.push(snap('emptied', container, { results: s.results }));
    return log;
  });

  t('search-states', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    const run = async (label: string, answer: (() => unknown) | null, state: Json = {}) => {
      apiAnswers = answer ? { searchProjectFiles: answer } : {};
      Object.assign(s, { error: '', notice: '', results: null, ...state });
      await call(m, 'runFilesSearch', project, root, container);
      await flush();
      log.push(snap(label, container, { error: s.error, notice: s.notice, running: s.running }));
    };
    await run('results', null);
    await run('no-results', () => ({ ok: true, files: [] }));
    await run('limit-hit', () => ({ ok: true, files: SEARCH_RESULT().files.slice(0, 1), limitHit: true }));
    await run('timed-out', () => ({ ok: true, files: SEARCH_RESULT().files.slice(0, 1), limitHit: true, timedOut: true }));
    await run('one-match', () => ({ ok: true, files: [{ path: 'a.txt', matches: [M(1, 0, 'Hello', '', '')] }] }));
    await run('with-notice', null, { notice: 'Replaced 2 occurrences.' });
    await run('with-notice-no-results', () => ({ ok: true, files: [] }), { notice: 'Replaced 1 occurrence.' });
    await run('failed-with-error', () => ({ ok: false, error: 'bad <glob>' }));
    await run('failed-no-error', () => ({ ok: false }));
    await run('rejected', () => Promise.reject(new Error('ipc down')));
    await run('cancelled', () => ({ cancelled: true, ok: true, files: [] }));
    await run('null-result', () => null);
    await run('empty-query', null, { query: '' });
    Object.assign(s, { query: '(', isRegex: true });
    await run('bad-regex', null, { query: '(', isRegex: true });
    Object.assign(s, { query: 'Hello', isRegex: false });
    return log;
  });

  t('search-race-and-live-container', async (m) => {
    const { container, project, root, s, viewer } = open(m, { query: 'Hello' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    const first = deferred();
    const second = deferred();
    const answers = [first, second];
    apiAnswers = { searchProjectFiles: () => answers.shift()?.promise };
    const a = call(m, 'runFilesSearch', project, root, container) as Promise<unknown>;
    log.push(snap('first-running', container, { running: s.running, request: s.request }));
    const b = call(m, 'runFilesSearch', project, root, container) as Promise<unknown>;
    second.resolve({ ok: true, files: [{ path: 'second.txt', matches: [M(1, 0, 'Hello', '', '')] }] });
    await b;
    log.push(snap('second-done', container, { running: s.running }));
    first.resolve({ ok: true, files: [{ path: 'first.txt', matches: [M(1, 0, 'Hello', '', '')] }] });
    await a;
    log.push(snap('first-ignored', container, { running: s.running, files: (s.results as { files: { path: string }[] }).files.map(f => f.path) }));
    // The view is drawn again while a search runs: the result goes to the one on screen.
    const late = deferred();
    apiAnswers = { searchProjectFiles: () => late.promise };
    const c = call(m, 'runFilesSearch', project, root, container) as Promise<unknown>;
    const fresh = document.createElement('div');
    fresh.id = 'ws-search';
    fresh.dataset.root = root;
    container.replaceWith(fresh);
    call(m, 'renderFilesSearch', project, root, fresh);
    late.resolve(SEARCH_RESULT());
    await c;
    await flush();
    log.push(snap('live-copy', fresh, { oldPainted: norm(container) }));
    // Neither copy is on screen: nothing is painted.
    const gone = deferred();
    apiAnswers = { searchProjectFiles: () => gone.promise };
    const d = call(m, 'runFilesSearch', project, root, fresh) as Promise<unknown>;
    viewer.innerHTML = '';
    gone.resolve(SEARCH_RESULT());
    await d;
    log.push({ label: 'no-live-copy', running: s.running, html: norm(fresh) });
    return log;
  });

  // ---------------------------------------------------------------- options

  t('options-and-fields', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello' }, { platform: 'darwin' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    const optBtn = (opt: string) => container.querySelector(`.ws-search-opt[data-opt="${opt}"]`) as HTMLElement;
    for (const opt of ['matchCase', 'wholeWord', 'isRegex', 'matchCase']) {
      optBtn(opt).click();
      await tick(0);
      log.push(snap(`click-${opt}`, container, { remembered: clone(filesUi(project).lastSearch) }));
    }
    // Shortcuts on the Mac: Option+Command+letter.
    const form = container.querySelector('.ws-search-form') as HTMLElement;
    const input = container.querySelector('.ws-search-input') as HTMLInputElement;
    const presses: [string, string, KeyboardEventInit][] = [
      ['KeyC', 'c', { altKey: true, metaKey: true }], ['KeyW', 'w', { altKey: true, metaKey: true }], ['KeyR', 'r', { altKey: true, metaKey: true }],
      ['KeyP', 'p', { altKey: true, metaKey: true }], ['KeyC', 'c', { altKey: true }], ['KeyC', 'c', { metaKey: true }], ['KeyC', 'c', { altKey: true, metaKey: true, ctrlKey: true }],
    ];
    const pressed: unknown[] = [];
    for (const [code, k, init] of presses) {
      const prevented = key(input, k, { code, ...init });
      await tick(0);
      pressed.push({ code, init, prevented, on: [...container.querySelectorAll('.ws-search-opt.on')].map(b => (b as HTMLElement).dataset.opt || 'all'), calls: clone(calls) });
      calls = [];
    }
    log.push({ label: 'mac-shortcuts', pressed });
    // Include and exclude fields.
    container.querySelector<HTMLElement>('.ws-search-details-toggle')?.click();
    log.push(snap('details-open', container, { showDetails: s.showDetails, focus: focusOf() }));
    const include = container.querySelector('.ws-search-include') as HTMLInputElement;
    const exclude = container.querySelector('.ws-search-exclude') as HTMLInputElement;
    type(include, 'src/**');
    type(exclude, 'dist');
    await tick(299);
    const beforeEnter = clone(calls);
    key(include, 'Enter');
    await tick(0);
    log.push(snap('fields', container, { include: s.include, exclude: s.exclude, beforeEnter, remembered: clone(filesUi(project).lastSearch) }));
    key(exclude, 'a');
    log.push({ label: 'other-key-in-exclude', calls: clone(calls) });
    // The Replace field repaints the results without searching.
    container.querySelector<HTMLElement>('.ws-search-replace-toggle')?.click();
    const replace = container.querySelector('.ws-replace-input') as HTMLInputElement;
    log.push(snap('replace-open', container, { focus: focusOf(), showReplace: s.showReplace }));
    calls = [];
    type(replace, 'World');
    await tick(1000);
    log.push(snap('replace-typed', container, { replace: s.replace }));
    // The shortcut keys reach the form from the Replace field as well.
    key(replace, 'ArrowDown');
    log.push({ label: 'arrow-down-to-results', focus: focusOf() });
    replace.focus();
    key(replace, 'Enter');
    await tick(0);
    log.push(snap('enter-in-replace-does-nothing', container));
    container.querySelector<HTMLElement>('.ws-search-replace-toggle')?.click();
    log.push(snap('replace-closed', container, { showReplace: s.showReplace, focus: focusOf() }));
    form.querySelector('input');
    return log;
  });

  t('shortcuts-linux', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello', showReplace: true });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    const input = container.querySelector('.ws-search-input') as HTMLInputElement;
    const presses: [string, string, KeyboardEventInit][] = [
      ['KeyC', 'c', { altKey: true }], ['KeyW', 'w', { altKey: true }], ['KeyR', 'r', { altKey: true }], ['KeyP', 'p', { altKey: true }],
      ['KeyC', 'c', { altKey: true, ctrlKey: true }], ['KeyC', 'c', { metaKey: true }], ['KeyX', 'x', { altKey: true }],
    ];
    const pressed: unknown[] = [];
    for (const [code, k, init] of presses) {
      const prevented = key(input, k, { code, ...init });
      await tick(0);
      pressed.push({ code, init, prevented, state: [s.matchCase, s.wholeWord, s.isRegex, s.preserveCase], calls: clone(calls) });
      calls = [];
    }
    log.push({ label: 'linux-shortcuts', pressed });
    confirmAnswer = false;
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    calls = [];
    const prevented = key(input, 'Enter', { altKey: true, ctrlKey: true });
    await flush();
    log.push({ label: 'ctrl-alt-enter', prevented, calls: clone(calls) });
    // Without Replace shown, the shortcut only shows the field.
    s.showReplace = false;
    key(input, 'Enter', { altKey: true, ctrlKey: true });
    await flush();
    log.push(snap('ctrl-alt-enter-shows-replace', container, { showReplace: s.showReplace }));
    return log;
  });

  // ---------------------------------------------------------------- results

  t('results-keyboard-and-collapse', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    log.push(snap('results', container));
    const input = container.querySelector('.ws-search-input') as HTMLInputElement;
    const items = () => [...container.querySelectorAll<HTMLElement>('.ws-search-results [tabindex="0"]')];
    log.push({ label: 'down-from-box', prevented: key(input, 'ArrowDown'), focus: focusOf() });
    const trail: unknown[] = [];
    const press = (k: string, init: KeyboardEventInit = {}) => { const prevented = key(document.activeElement as HTMLElement, k, init); trail.push({ k, init, prevented, focus: focusOf() }); };
    press('ArrowDown'); press('ArrowDown'); press('ArrowDown'); press('ArrowDown'); press('ArrowDown'); press('ArrowDown'); press('ArrowDown'); press('ArrowDown'); press('ArrowDown');
    press('ArrowUp'); press('ArrowUp');
    log.push({ label: 'arrows', trail, count: items().length });
    // Left/Right on a file row folds it.
    items()[0].focus();
    press('ArrowLeft');
    log.push(snap('folded-by-arrow', container, { collapsed: [...(s.collapsed as Set<string>)], focus: focusOf() }));
    press('ArrowRight');
    log.push(snap('unfolded-by-arrow', container, { collapsed: [...(s.collapsed as Set<string>)] }));
    press('Enter');
    log.push(snap('enter-on-file', container, { collapsed: [...(s.collapsed as Set<string>)] }));
    items()[0].click();
    log.push(snap('click-file', container, { collapsed: [...(s.collapsed as Set<string>)] }));
    items()[0].click();
    // ArrowUp from the first row returns to the box.
    items()[0].focus();
    press('ArrowUp');
    log.push({ label: 'up-from-first', focus: focusOf() });
    // Space opens, other keys do nothing, Left/Right on a match do nothing.
    items()[1].focus();
    const quiet: unknown[] = [];
    for (const [k, init] of [['a', {}], ['ArrowLeft', {}], ['ArrowRight', {}], ['Backspace', {}], [' ', {}]] as [string, KeyboardEventInit][]) {
      const prevented = key(document.activeElement as HTMLElement, k, init);
      await flush();
      quiet.push({ k, prevented, calls: clone(calls) });
      calls = [];
    }
    log.push({ label: 'match-keys', quiet });
    // Collapse All, then expand all, through the head's handlers.
    const handlers = call(m, 'filesSearchHeadHandlers', project, root, document.querySelector('.ws-body--files')) as Record<string, () => void>;
    log.push({ handlers: Object.keys(handlers) });
    handlers['search-collapse']();
    log.push(snap('collapse-all', container, { collapsed: [...(s.collapsed as Set<string>)] }));
    handlers['search-collapse']();
    log.push(snap('expand-all', container, { collapsed: [...(s.collapsed as Set<string>)] }));
    s.results = null;
    handlers['search-collapse']();
    log.push({ label: 'collapse-without-results', collapsed: [...(s.collapsed as Set<string>)] });
    return log;
  });

  t('dismiss-and-clear', async (m) => {
    const { container, project, root, s, body } = open(m, { query: 'Hello' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    const rows = () => [...container.querySelectorAll<HTMLElement>('.ws-search-results [tabindex="0"]')];
    const act = (row: HTMLElement, name: string) => row.querySelector<HTMLElement>(`.ws-search-act[data-act="${name}"]`)?.click();
    // Dismiss a match; the last match of a file takes the file with it.
    act(rows()[2], 'dismiss');
    log.push(snap('dismiss-match', container));
    key(rows()[1], 'Delete');
    log.push(snap('delete-key', container));
    key(rows()[1], 'Backspace');
    log.push(snap('backspace-alone', container));
    key(rows()[1], 'Backspace', { metaKey: true });
    log.push(snap('backspace-meta', container));
    const fileRow = container.querySelector('.ws-search-file') as HTMLElement;
    act(fileRow, 'dismiss-file');
    log.push(snap('dismiss-file', container, { files: (s.results as { files: { path: string }[] }).files.map(f => f.path) }));
    key(rows()[1], 'Backspace', { ctrlKey: true });
    log.push(snap('backspace-ctrl', container));
    key(container.querySelector('.ws-search-file') as HTMLElement, 'Delete');
    log.push(snap('delete-file-key', container));
    // Clear and refresh from the head.
    const handlers = call(m, 'filesSearchHeadHandlers', project, root, body) as Record<string, () => void>;
    handlers['search-refresh']();
    await flush();
    log.push(snap('refresh', container));
    handlers['search-clear']();
    log.push(snap('clear', container, { query: s.query, results: s.results, request: s.request, remembered: clone(filesUi(project).lastSearch) }));
    // A head without the view drawn does nothing.
    document.querySelector('#ws-search')?.remove();
    handlers['search-refresh']();
    handlers['search-collapse']();
    await flush();
    log.push({ label: 'no-container', calls: clone(calls) });
    return log;
  });

  t('context-menus', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello', replace: 'Bye' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    const menuOn = async (el: HTMLElement) => {
      menus = [];
      calls = [];
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 34 });
      el.dispatchEvent(event);
      const items = menus[0] || [];
      const entry: Json = { prevented: event.defaultPrevented, calls: clone(calls), clicks: [] };
      for (const item of items) {
        calls = [];
        await item.onClick?.();
        await flush();
        (entry.clicks as unknown[]).push({ label: item.label, calls: clone(calls) });
      }
      return entry;
    };
    log.push({ label: 'file-menu', ...await menuOn(container.querySelector('.ws-search-file') as HTMLElement) });
    s.showReplace = true;
    call(m, 'renderFilesSearch', project, root, container);
    await flush();
    log.push({ label: 'file-menu-with-replace', ...await menuOn(container.querySelector('.ws-search-file') as HTMLElement) });
    log.push(snap('after-menu', container));
    // A match has no menu of its own.
    menus = [];
    container.querySelector('.ws-search-match')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    log.push({ label: 'match-menu', menus: menus.length });
    return log;
  }, { platform: 'win32' });

  t('show-more', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello' });
    const log: unknown[] = [];
    s.shown = 2;
    call(m, 'renderFilesSearch', project, root, container);
    apiAnswers = { searchProjectFiles: () => { return { ok: true, files: SEARCH_RESULT().files }; } };
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    log.push(snap('first-page', container, { shown: s.shown }));
    s.shown = 3;
    call(m, 'paintSearchResults', project, root, container);
    log.push(snap('page-3', container));
    const more = container.querySelector('.ws-search-more') as HTMLElement | null;
    log.push({ label: 'more-button', text: more?.textContent || null });
    s.shown = 2;
    call(m, 'paintSearchResults', project, root, container);
    (container.querySelector('.ws-search-more') as HTMLElement).click();
    log.push(snap('clicked-more', container, { shown: s.shown }));
    // The focused row keeps the focus across a repaint.
    s.shown = 100;
    call(m, 'paintSearchResults', project, root, container);
    (container.querySelectorAll('.ws-search-match')[1] as HTMLElement).focus();
    call(m, 'paintSearchResults', project, root, container);
    log.push({ label: 'focus-kept', focus: focusOf() });
    // Collapsed files draw no matches, and the page counts only drawn ones.
    s.collapsed = new Set(['src/app.ts']);
    s.shown = 2;
    call(m, 'paintSearchResults', project, root, container);
    log.push(snap('collapsed-and-paged', container));
    call(m, 'paintSearchResults', project, root, null);
    return log;
  });

  // ---------------------------------------------------------------- open a result

  t('open-match', async (m) => {
    const { container, project, root } = open(m, { query: 'Hello' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    const matches = () => [...container.querySelectorAll<HTMLElement>('.ws-search-match')];
    const selectCalls: unknown[][] = [];
    // No editor yet: only the open call.
    matches()[0].click();
    await flush();
    log.push(snap('click-no-editor', container));
    // The editor shows the file: its range is selected.
    editors.set('p1', { root, rel: 'src/app.ts', panel: { selectRange: (...args: unknown[]) => { selectCalls.push(args); calls.push(['selectRange', ...args]); } } });
    matches()[1].click();
    await flush();
    log.push(snap('click-with-editor', container, { selectCalls: clone(selectCalls) }));
    // Another file in the editor: no selection.
    editors.set('p1', { root, rel: 'other.ts', panel: { selectRange: (...args: unknown[]) => { calls.push(['selectRange-wrong-file', ...args]); } } });
    matches()[2].click();
    await flush();
    log.push(snap('click-other-file', container));
    editors.set('p1', { root: '/elsewhere', rel: 'README.md', panel: { selectRange: (...args: unknown[]) => { calls.push(['selectRange-wrong-root', ...args]); } } });
    matches()[3].click();
    await flush();
    log.push(snap('click-other-root', container));
    // Enter and Space open as well; the selected mark moves.
    matches()[4].focus();
    key(matches()[4], 'Enter');
    await flush();
    log.push(snap('enter-opens', container, { selectedKeys: matches().filter(el => el.classList.contains('selected')).map(el => el.dataset.key) }));
    key(matches()[0], ' ');
    await flush();
    log.push(snap('space-opens', container, { selectedKeys: matches().filter(el => el.classList.contains('selected')).map(el => el.dataset.key), titles: matches().map(el => el.title) }));
    // A row not in a results list is still opened.
    const lone = document.createElement('div');
    await call(m, 'openSearchMatch', project, root, { path: 'lone.ts' }, M(1, 0, 'Hello', '', ''), lone);
    await call(m, 'openSearchMatch', project, root, { path: 'none.ts' }, M(1, 0, 'Hello', '', ''), null);
    log.push({ label: 'lone', cls: lone.className, calls: clone(calls) });
    return log;
  });

  // ---------------------------------------------------------------- replace

  t('replace-flow', async (m) => {
    const { container, project, root, s } = open(m, { query: 'Hello', replace: 'Bye <b>' });
    const log: unknown[] = [];
    call(m, 'renderFilesSearch', project, root, container);
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    log.push(snap('plain', container));
    // Replace All shows the Replace field first.
    (container.querySelector('.ws-replace-all') as HTMLElement).click();
    await flush();
    log.push(snap('replace-all-shows-field', container, { showReplace: s.showReplace, focus: focusOf() }));
    log.push(snap('replace-preview', container));
    // Replace a match, a file.
    apiAnswers = { replaceInProjectFiles: () => ({ ok: true, replaced: 1, files: 1 }) };
    (container.querySelectorAll('.ws-search-match')[1].querySelector('[data-act="replace"]') as HTMLElement).click();
    await flush();
    log.push(snap('replace-one', container, { notice: s.notice }));
    apiAnswers = { replaceInProjectFiles: () => ({ ok: true, replaced: 3, files: 2, skipped: [{ path: 'a.txt', reason: 'changed' }, { path: 'b.txt', reason: 'binary' }, { path: 'c.txt', reason: 'x' }, { path: 'd.txt', reason: 'y' }] }) };
    (container.querySelector('.ws-search-file [data-act="replace-file"]') as HTMLElement).click();
    await flush();
    log.push(snap('replace-file', container, { notice: s.notice }));
    // Replace All: declined, accepted, failed.
    confirmAnswer = false;
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('replace-all-declined', container));
    confirmAnswer = true;
    apiAnswers = { replaceInProjectFiles: () => ({ ok: true, replaced: 1, files: 1 }) };
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('replace-all-done', container, { notice: s.notice }));
    apiAnswers = { replaceInProjectFiles: () => ({ ok: false, error: 'locked <file>' }) };
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('replace-all-failed', container, { notice: s.notice }));
    apiAnswers = { replaceInProjectFiles: () => ({ ok: false }) };
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('replace-all-failed-default', container));
    apiAnswers = { replaceInProjectFiles: () => Promise.reject(new Error('ipc down')) };
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('replace-all-rejected', container));
    // The delete wording, one match, no results.
    s.replace = '';
    apiAnswers = { searchProjectFiles: () => ({ ok: true, files: [{ path: 'a.txt', matches: [M(1, 0, 'Hello', '', '')] }] }) };
    await call(m, 'runFilesSearch', project, root, container);
    await flush();
    calls = [];
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('delete-wording', container));
    s.results = null;
    await call(m, 'replaceAllResults', project, root, container);
    log.push(snap('nothing-to-replace', container));
    // Replacement from a disconnected container paints into the live copy.
    apiAnswers = {};
    s.results = SEARCH_RESULT();
    const detached = document.createElement('div');
    detached.innerHTML = '<div class="ws-search-summary"></div>';
    await call(m, 'replaceSearchMatches', project, root, detached, [{ path: 'src/app.ts', matches: [M(3, 12, 'Hello', '', '')] }]);
    log.push(snap('detached', container, { detached: norm(detached), notice: s.notice }));
    return log;
  });

  // ---------------------------------------------------------------- the global shortcut

  t('global-shortcuts', async (m) => {
    const { container, project, root, s, body } = open(m, { query: '' }, { platform: 'darwin' });
    const log: unknown[] = [];
    const mac = { metaKey: true, shiftKey: true };
    const press = async (label: string, code: string, init: KeyboardEventInit, on: EventTarget = document) => {
      calls = [];
      const event = new KeyboardEvent('keydown', { code, key: code.slice(3).toLowerCase(), bubbles: true, cancelable: true, ...init });
      on.dispatchEvent(event);
      await flush();
      log.push({ label, prevented: event.defaultPrevented, view: filesUi(project).view, side: sideViews.get(project.id) || null, showReplace: s.showReplace, query: s.query, pending: s.pending, focusOnRender: s.focusOnRender, calls: clone(calls) });
    };
    await press('cmd-shift-f-opens', 'KeyF', mac);
    await press('cmd-shift-h-with-replace', 'KeyH', mac);
    await press('cmd-shift-e-explorer', 'KeyE', mac);
    // With the search view up, the view is drawn again.
    sideViews.set(project.id, 'search');
    call(m, 'renderFilesSearch', project, root, container);
    await press('already-search', 'KeyF', mac);
    log.push(snap('redrawn', container));
    await press('ctrl-instead-of-meta', 'KeyF', { ctrlKey: true, shiftKey: true });
    await press('no-shift', 'KeyF', { metaKey: true });
    await press('with-alt', 'KeyF', { ...mac, altKey: true });
    await press('other-key', 'KeyG', mac);
    // The editor's one-line selection becomes the query.
    const doc = 'one\ntwo';
    const dom = document.createElement('div');
    const inner = document.createElement('button');
    dom.appendChild(inner);
    document.body.appendChild(dom);
    let range = { from: 0, to: 3 };
    editors.set(project.id, { panel: { editorView: { dom, state: { selection: { main: range }, sliceDoc: (from: number, to: number) => doc.slice(from, to) } } } });
    inner.focus();
    await press('editor-selection', 'KeyF', mac);
    range = { from: 0, to: 7 };
    editors.set(project.id, { panel: { editorView: { dom, state: { selection: { main: range }, sliceDoc: (from: number, to: number) => doc.slice(from, to) } } } });
    s.query = '';
    s.pending = false;
    await press('editor-selection-multiline', 'KeyF', mac);
    range = { from: 2, to: 2 };
    editors.set(project.id, { panel: { editorView: { dom, state: { selection: { main: range }, sliceDoc: (from: number, to: number) => doc.slice(from, to) } } } });
    await press('editor-selection-empty', 'KeyF', mac);
    // No Files tab on screen, or hidden: nothing happens.
    Object.defineProperty(body, 'offsetParent', { value: null, configurable: true });
    await press('hidden-tab', 'KeyF', mac);
    body.remove();
    await press('no-tab', 'KeyF', mac);
    w.selectedProject = () => null;
    mountView(project);
    await press('no-project', 'KeyF', mac);
    w.projectViewer = null;
    await press('no-viewer', 'KeyF', mac);
    return log;
  }, { platform: 'darwin' });

  t('global-shortcuts-linux', async (m) => {
    const { project, s } = open(m, { query: '' });
    const log: unknown[] = [];
    const press = async (label: string, code: string, init: KeyboardEventInit) => {
      calls = [];
      const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...init });
      document.dispatchEvent(event);
      await flush();
      log.push({ label, prevented: event.defaultPrevented, view: filesUi(project).view, showReplace: s.showReplace, calls: clone(calls) });
    };
    await press('ctrl-shift-f', 'KeyF', { ctrlKey: true, shiftKey: true });
    await press('ctrl-shift-h', 'KeyH', { ctrlKey: true, shiftKey: true });
    await press('ctrl-shift-e', 'KeyE', { ctrlKey: true, shiftKey: true });
    await press('meta-ignored', 'KeyF', { metaKey: true, shiftKey: true });
    return log;
  });

  // ---------------------------------------------------------------- the published names

  test('the island publishes every global of project-files-search.js, and the constants', () => {
    for (const name of PROJECT_FILES_SEARCH_GLOBALS) {
      expect(typeof w[name], name).toBe('function');
    }
    for (const name of PROJECT_FILES_SEARCH_VALUES) expect(w[name], name).toBe((search as unknown as Record<string, unknown>)[name]);
    expect(PROJECT_FILES_SEARCH_GLOBALS.length).toBe(20);
  });

  test('installing again does not add a second shortcut listener', () => {
    installProjectFilesSearch();
    installProjectFilesSearch();
    const project = setPage({ platform: 'darwin' });
    mountView(project);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    expect(calls.filter(c => c[0] === 'setFilesSideView')).toHaveLength(1);
  });
});
