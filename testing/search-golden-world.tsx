// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/// <reference types="node" />
// The world of the Files tab's Search goldens (src/renderer/views/project-files/search.golden*.test.tsx):
// stand-ins on window for what the rest of the page gives the view, which record what it asks; the
// view mounted in its page; and the steps the cases share. The test files hold the vi.mock calls.
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import * as search from '../src/renderer/views/project-files/search';
import { installProjectFilesSearch } from '../src/renderer/views/project-files/search-island';
import { escapeAttr, escapeHtml } from '../src/renderer/ui/utils';
import * as TextSearch from '../shared/src/text-search';
import { golden } from './golden-api';
import { byId, first, invoke } from './must';
import { PROJECT_FILES_SEARCH_GLOBALS, PROJECT_FILES_SEARCH_VALUES, installProjectFilesSearch as publishSearchNames } from './page-names/views/project-files/search-island';

const GOLDENS = path.join(import.meta.dirname, 'golden/r13a/__goldens__');

type Target = typeof search;
export type Json = Record<string, unknown>;
export const w: Record<string, unknown> = Object.assign(window, Object.fromEntries<unknown>([]));

// --- Helpers ---

interface Menu {
  label?: string;
  onClick?: () => unknown;
}
interface World {
  /** What the stand-ins were asked, in order. */
  calls: unknown[][];
  menus: Menu[][];
  apiAnswers: Record<string, (...args: unknown[]) => unknown>;
  confirmAnswer: boolean;
  sideViews: Map<string, string>;
}
export const world: World = { calls: [], menus: [], apiAnswers: {}, confirmAnswer: true, sideViews: new Map() };

export const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value === undefined ? null : value)) as T;
export const flush = async (): Promise<void> => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
export const tick = async (ms: number): Promise<void> => {
  vi.advanceTimersByTime(ms);
  await flush();
};
export const norm = (node: Node | null): string | null => (node ? golden.normalizeHtml(node, { inner: true }) : null);
export const normHtml = (html: string): string => (html ? golden.normalizeHtml(html) : '');
export const call = (m: Target, name: string, ...args: unknown[]): unknown => invoke(m, name, ...args);

// --- The page around the view: stand-ins for what other files give it (they record) ---

interface Project {
  id: string;
  root: string;
  name?: string;
}
type Ui = Json & { root: string; roots: Map<string, Json> };
const uiStore = new Map<string, Ui>();

export function filesUi(project: Project): Ui {
  let ui = uiStore.get(project.id);
  if (!ui) {
    ui = { root: project.root, roots: new Map<string, Json>() };
    uiStore.set(project.id, ui);
  }
  return ui;
}
function currentFilesRoot(project: Project): string {
  return filesUi(project).root;
}
function filesState(project: Project, root: string = currentFilesRoot(project)): Json {
  const { roots } = filesUi(project);
  let state = roots.get(root);
  if (!state) {
    state = { root, expanded: new Set(), selected: null };
    roots.set(root, state);
  }
  return state;
}
export const editors = new Map<string, unknown>();

/** The answer of a call of the api that a case has not given one for. */
function defaultAnswer(name: string): unknown {
  return name === 'searchProjectFiles' ? SEARCH_RESULT() : { ok: true };
}

export function setPage(opts: { platform?: string } = {}): Project {
  const project: Project = { id: 'p1', root: '/work/shop', name: 'shop' };
  w.escapeHtml = escapeHtml;
  w.escapeAttr = escapeAttr;
  w.pathBasename = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() || '';
  w.parentRelative = (rel: string) => {
    const i = Math.max(rel.lastIndexOf('/'), rel.lastIndexOf('\\'));
    return i < 0 ? '' : rel.slice(0, i);
  };
  w.filesUi = filesUi;
  w.currentFilesRoot = currentFilesRoot;
  w.filesState = filesState;
  w.projectEntryPath = (root: string, rel = '') => root.replace(/[\\/]$/, '') + (rel ? '/' + rel : '');
  w.selectedProject = () => project;
  w.showProjectTab = (p: Project, tab: string) => {
    world.calls.push(['showProjectTab', p.id, tab]);
  };
  w.showContextMenu = (items: { label?: string; icon?: string; sep?: boolean; onClick?: () => unknown }[], at: unknown) => {
    world.menus.push(items.filter((i) => !i.sep));
    world.calls.push(['showContextMenu', items.map((i) => (i.sep ? { sep: true } : { label: i.label, icon: i.icon || null })), at]);
  };
  w.fileIconHtml = (name: string) => `<i class="fi" data-name="${escapeAttr(name)}"></i>`;
  w.PICONS = new Proxy({}, { get: (_t, name) => (size?: number) => `<i class="pi pi-${String(name)}" data-size="${size}"></i>` });
  w.FICONS = new Proxy({}, { get: (_t, name) => (size?: number) => `<i class="fic fic-${String(name)}" data-size="${size}"></i>` });
  w.projectEditors = editors;
  w.openFileInProjectEditor = (p: Project, rel: string, o: unknown) => {
    world.calls.push(['openFileInProjectEditor', p.id, rel, clone(o)]);
    return Promise.resolve();
  };
  setPageViews();
  setPageApi(opts.platform);
  return project;
}

function setPageViews(): void {
  w.setFilesSideView = (p: Project, _body: HTMLElement, view: string) => {
    world.calls.push(['setFilesSideView', p.id, view]);
    const changed = (world.sideViews.get(p.id) || 'explorer') !== view;
    world.sideViews.set(p.id, view);
    return changed;
  };
  w.filesSideView = (p: Project) => world.sideViews.get(p.id) || 'explorer';
  w.TextSearch = TextSearch;
  w.confirm = (message: string) => {
    world.calls.push(['confirm', message]);
    return world.confirmAnswer;
  };
  w.alert = (message: string) => {
    world.calls.push(['alert', message]);
  };
  if (!(globalThis as { CSS?: { escape?: unknown } }).CSS?.escape) {
    Reflect.set(globalThis, 'CSS', { escape: (s: string) => s.replace(/[^a-zA-Z0-9_\u00a0-\uffff-]/g, (ch) => `\\${ch}`) });
  }
}

function setPageApi(platform: string | undefined): void {
  const api: Record<string, unknown> = { platform: platform || 'linux' };
  for (const name of ['searchProjectFiles', 'replaceInProjectFiles', 'writeClipboard']) {
    api[name] = (...args: unknown[]) => {
      world.calls.push([name, ...clone(args)]);
      const given: Partial<World['apiAnswers']> = world.apiAnswers;
      const answer = given[name];
      return Promise.resolve(answer ? answer(...args) : defaultAnswer(name)); // the same promise when the answer already is one
    };
  }
  w.api = api;
}

/** The Files tab around the view: #project-viewer > .ws-body--files > #ws-search. */
export function mountView(project: Project): { viewer: HTMLElement; body: HTMLElement; container: HTMLElement } {
  document.body.innerHTML = '<div id="project-viewer"><div class="ws-body ws-body--files"><div id="ws-search" class="ws-search"></div><div id="ws-files-list"><div class="ws-file-row" tabindex="0"></div></div></div></div>';
  const viewer = byId('project-viewer');
  w.projectViewer = viewer;
  const body = first(viewer, '.ws-body--files');
  Object.defineProperty(body, 'offsetParent', { value: viewer, configurable: true });
  const container = first(viewer, '#ws-search');
  container.dataset.root = project.root;
  return { viewer, body, container };
}

// --- Fixtures ---

export const M = (...[line, column, text, before, after]: [number, number, string, string, string]) => ({ line, column, length: text.length, text, before, after });
export const SEARCH_RESULT = () =>
  clone({
    ok: true,
    files: [
      { path: 'src/app.ts', matches: [M(3, 12, 'Hello', '  const x = ', ' world;'), M(9, 4, 'Hello', 'a'.repeat(60), ' there <b>'), M(12, 0, 'Hello', '        ', '')] },
      { path: 'README.md', matches: [M(1, 2, 'Hello', '# ', ', "shop" & more')] },
      { path: 'docs/guide <x>.md', matches: [M(5, 0, 'Hello', '', ' again'), M(7, 3, 'Hello', 'say ', ' to all')] },
    ],
  });
export const QUERY = { query: 'Hello', replace: 'Bye <b>', matchCase: true, wholeWord: false, isRegex: false, preserveCase: false, include: 'src/**, *.md', exclude: 'dist "x"', showReplace: true, showDetails: true };
export const deferred = () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

export function key(el: Element | Document, k: string, init: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(event);
  return event.defaultPrevented;
}
export function type(el: HTMLInputElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
export const focusOf = () => {
  const a = document.activeElement;
  return a && a !== document.body ? { tag: a.tagName, cls: a.className, key: a.getAttribute('data-key') || null } : null;
};

/** The hooks of a goldens' describe, and the steps its cases share. Call it inside the describe. */
export function searchScenes() {
  beforeAll(() => {
    setPage();
    installProjectFilesSearch();
    publishSearchNames();
  });
  afterAll(() => {
    document.removeEventListener('keydown', search.onFilesSearchShortcut, true);
    for (const name of [...PROJECT_FILES_SEARCH_GLOBALS, ...PROJECT_FILES_SEARCH_VALUES]) Reflect.deleteProperty(window, name);
    document.body.innerHTML = '';
  });
  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(world, { calls: [], menus: [], apiAnswers: {}, confirmAnswer: true, sideViews: new Map<string, string>() });
    uiStore.clear();
    editors.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const skip = !!golden.missingDeps();
  const t = (name: string, run: (m: Target) => unknown, page: Parameters<typeof setPage>[0] = {}) =>
    test.skipIf(skip)(name, async () => {
      setPage(page);
      const value = clone(await run(search));
      golden.matchGolden(`search-${name}`, value, { dir: GOLDENS });
      expect(value).toBeTruthy();
    });

  /** A page with the view drawn for the project's current root. */
  const open = (m: Target, state: Json = {}, page: Parameters<typeof setPage>[0] = {}) => {
    const project = setPage(page);
    const scene = mountView(project);
    const s = m.filesSearchState(project, project.root);
    Object.assign(s, state);
    return { project, ...scene, s, root: project.root };
  };
  const snap = (label: string, container: Node | null, extra: Json = {}) => {
    const entry = { label, html: norm(container), focus: focusOf(), calls: clone(world.calls), ...extra };
    world.calls = [];
    return entry;
  };
  return { t, open, snap };
}
