// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel's page (file-panel.fixtures.ts): the stubs it loads with, and how a scenario drives it.
/// <reference lib="dom" />

import { evaluate, list, pageFunction, element, copyOf, jsonOrNull, editableView } from '../read';

type Win = Window & typeof globalThis & Record<string, unknown>;

/** What the harness env gives (testing/golden/env.js, with the interactions). */
export interface Env {
  window: Win;
  document: Document;
  fake: { take(): unknown[]; setResult(method: string, result: unknown): void; emit(method: string, ...args: unknown[]): number };
  console: unknown[];
  errors: { message?: string }[];
  click(selector: string | Element): Promise<unknown>;
  dispatch(selector: string | Element | Document, type: string, init?: object, ctor?: string): Promise<unknown>;
  tick(ms: number): Promise<unknown>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  run(fn: (window: Win) => unknown): Promise<unknown>;
  settle(): Promise<void>;
}

export interface Helpers {
  env: Env;
  /** A page function by its global name; awaited. */
  call(name: string, ...args: unknown[]): Promise<unknown>;
  /** Start a call without waiting for it. */
  start(name: string, ...args: unknown[]): Promise<unknown>;
  /** Record the panel's HTML, the api calls, the page's log, the saved state and the console since the last snap. */
  snap(label: string, extra?: unknown): void;
  /** Record a value. */
  record(label: string, value: unknown): void;
  /** Run code in the page (lexical globals too). */
  page(code: string): unknown;
  /** The viewer of a session's tab. */
  viewer(sessionId: string, filePath: string): Record<string, unknown> | null;
  /** The last diff view the page made. */
  lastDiffView(): { edit(text: string): void };
  /** Set what the page's api answers. */
  answer(method: string, result: unknown): void;
}

export interface Scenario {
  results?: Record<string, unknown>;
  localStorage?: Record<string, string>;
  run: (h: Helpers) => Promise<void>;
}

// --- The page: what app.js, projects-view.js and the viewers give the panel ---

/**
 * A classic script run in the page after the viewers are installed: the
 * lexical globals and the functions the panel calls (app.js, projects-view.js,
 * icons.js), as recording stand-ins, a viewer and the diff views that draw
 * their state as text, and the browser features jsdom has not (layout).
 */
export const PAGE_STUBS = `
var __log = [];
var __views = [];
const openSessions = new Map();
const sessionMap = new Map();
const pendingSessions = new Map();
const iconSet = (own) => new Proxy(own, { get: (target, name) => (name in target ? target[name] : () => '') });
const ICONS = iconSet({ folderSearch: (size) => '<svg class="icon-folder-search" width="' + size + '" height="' + size + '"></svg>' });
const PICONS = iconSet({});
window.alert = (message) => { __log.push(['alert', String(message)]); };
Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { get() { return parseInt(this.style.width, 10) || 0; }, configurable: true });
Element.prototype.scrollIntoView = function (options) { __log.push(['scrollIntoView', this.dataset.path, options]); };
function showContextMenu(items, at) { __log.push(['showContextMenu', items.filter(i => !i.sep && !i.head).map(i => i.label), at && at.x === undefined ? 'anchor' : at && [at.x, at.y]]); }
function projectTreeReveal(tab) { __log.push(['projectTreeReveal', tab.path]); return null; }

class FakeViewerPanel {
  constructor(el, opts) {
    this.el = el;
    this.opts = opts;
    this.filePath = '';
    this.saved = '';
    this.content = '';
    this.missing = false;
    this.toolbar = { closeBtn: {} };
    this.editorView = { requestMeasure() { __log.push(['requestMeasure']); }, focus() { __log.push(['focus']); } };
    this.view = document.createElement('div');
    this.view.className = 'fake-viewer';
    el.appendChild(this.view);
  }
  draw() { this.view.textContent = this.filePath + ' | ' + this.content + (this.isDirty() ? ' | unsaved' : '') + (this.missing ? ' | missing' : ''); }
  open(title, filePath, content, preview) {
    preview = preview || {};
    this.filePath = filePath;
    this.saved = content;
    this.content = content;
    this.missing = !!preview.missing;
    __log.push(['open', title, filePath, { line: preview.line || null, column: preview.column || null, missing: !!preview.missing }]);
    this.draw();
    if (preview.line) this.goToLocation(preview.line, preview.column);
  }
  type(text) { this.content = text; this.draw(); this.opts.onDirtyChange && this.opts.onDirtyChange(); }
  isDirty() { return this.content !== this.saved; }
  async confirmLeave() { return true; }
  goToLocation(line, column) { __log.push(['goToLocation', line, column === undefined ? null : column]); }
  async relocate(title, filePath) { __log.push(['relocate', title, filePath]); this.filePath = filePath; this.draw(); }
  dispose(options) { __log.push(['dispose', !!(options && options.discard)]); }
}
window.ViewerPanel = FakeViewerPanel;

function fakeDiffView(kind, parent, oldContent, newContent, filePath) {
  const view = { kind, text: newContent, oldContent, filePath, destroyed: false };
  view.dom = document.createElement('div');
  view.dom.className = 'fake-diff ' + kind;
  view.dom.tabIndex = 0;
  view.dom.textContent = kind + ': ' + oldContent + ' -> ' + newContent;
  view.dom.focus = function () { __log.push(['diff focus', kind]); };
  view.destroy = function () { view.destroyed = true; __log.push(['diff destroy', kind]); };
  view.edit = function (text) { view.text = text; };
  const doc = { toString: () => view.text };
  view.state = { doc };
  if (kind === 'side-by-side') view.b = { state: { doc } };
  parent.appendChild(view.dom);
  __views.push(view);
  __log.push(['diff view', kind, filePath]);
  return view;
}
window.createMergeViewer = (parent, oldContent, newContent, filePath) => fakeDiffView('side-by-side', parent, oldContent, newContent, filePath);
window.createUnifiedMergeViewer = (parent, oldContent, newContent, { filename }) => fakeDiffView('inline', parent, oldContent, newContent, filename);
`;

/** The page's lexical globals the TypeScript twin reads by bare name (renderReact's `lexical`). */
export const PAGE_LEXICAL = ['sessionMap', 'openSessions', 'pendingSessions', 'ICONS', 'PICONS', 'showContextMenu'];

// --- Driving the page ---

export async function playScenario(env: Env, scenario: Scenario, normalize: (element: unknown) => string): Promise<unknown[]> {
  const steps: unknown[] = [];
  const win = env.window;
  const page = (code: string): unknown => evaluate(win, code);
  const log = () => list(win.__log).splice(0);
  const storage = () => {
    const out: Record<string, string> = {};
    for (let i = 0; i < win.localStorage.length; i++) {
      const key = String(win.localStorage.key(i));
      out[key] = String(win.localStorage.getItem(key));
    }
    return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
  };
  const fn = (name: string) => pageFunction(win, name);
  const h: Helpers = {
    env,
    async call(name, ...args) {
      const result = await fn(name)(...args);
      await env.settle();
      return result;
    },
    start(name, ...args) {
      return Promise.resolve(fn(name)(...args));
    },
    snap(label, extra) {
      const area = element(env.document.getElementById('terminal-area'));
      steps.push({
        label,
        // The tabs' class counts the EditorTabs made since the module loaded: a window of its own starts at 1.
        html: normalize(area).replace(/editor-tabs-\d+/g, 'editor-tabs-N'),
        calls: env.fake.take(),
        log: log(),
        storage: storage(),
        console: env.console.splice(0),
        errors: env.errors.splice(0).map((error) => String(error.message).slice(0, 200)),
        extra: extra ?? null,
      });
    },
    record(label, value) {
      steps.push({ label, value: copyOf(value) });
    },
    page,
    viewer(sessionId, filePath) {
      const panel = page(`(filePanelState.get(${JSON.stringify(sessionId)}).editors.find(${JSON.stringify(filePath)}) || {}).panel || null`);
      return jsonOrNull(panel);
    },
    lastDiffView() {
      return editableView(page('__views[__views.length - 1]'));
    },
    answer(method, result) {
      env.fake.setResult(method, result);
    },
  };
  await scenario.run(h);
  await env.settle();
  steps.push({ label: 'end', calls: env.fake.take(), log: log(), storage: storage(), console: env.console.splice(0), errors: env.errors.splice(0).map((error) => String(error.message).slice(0, 200)) });
  return steps;
}
