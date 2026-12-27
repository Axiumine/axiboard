// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's page (files.fixtures.ts): its markup and stubs, and how a scenario drives it.
/// <reference lib="dom" />

import { list, callPage, element, jsonList } from '../read';
import type { Transfer } from './data-transfer';
import { dataTransferOf } from './data-transfer';

/** The environment the golden harness gives (createEnv + interactions); only what the steps use. */
export interface Env {
  window: Window & typeof globalThis & Record<string, unknown>;
  fake: { take(): unknown[]; setResult(method: string, result: unknown): void };
  dialogs: unknown[];
  console: unknown[];
  html(selector: string): string;
  eval(code: string): unknown;
  click(selector: string): Promise<unknown>;
  change(selector: string, value: string): Promise<unknown>;
  dispatch(selector: string, type: string, init?: Record<string, unknown>, ctor?: string): Promise<unknown>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  tick(ms: number): Promise<void>;
  run<T>(fn: (win: Window & typeof globalThis & Record<string, unknown>) => T): Promise<T>;
}

interface Driver {
  env: Env;
  /** A page function by its global name, as a legacy caller calls it; awaited. */
  call(name: string, ...args: unknown[]): Promise<unknown>;
  click(selector: string): Promise<void>;
  change(selector: string, value: string): Promise<void>;
  /** A click with modifiers. */
  clickWith(selector: string, init: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }): Promise<void>;
  /** A context menu event on an element. */
  contextMenu(selector: string): Promise<void>;
  /** A drag event with a fake dataTransfer (shared between the calls of one drag). */
  drag(selector: string, type: 'dragstart' | 'dragover' | 'dragleave' | 'drop' | 'dragend', init?: { clientY?: number; types?: string[] }): Promise<void>;
  /** An event on the window. */
  windowEvent(type: string, init?: Record<string, unknown>): Promise<void>;
  tick(ms: number): Promise<void>;
  /** Run code in the page. */
  evalPage(code: string): unknown;
  /** Change what a window.api method answers. */
  setResult(method: string, result: unknown): void;
  /** Click the item of the last menu with this label. */
  pick(label: string): Promise<void>;
  /** The items of the last menu, without their functions. */
  menu(): unknown[];
  /** Record the list's HTML, the viewers, storage, effects, api calls, dialogs and console since the last snap. */
  snap(label: string): void;
  /** Record a value in the steps. */
  record(label: string, value: unknown): void;
}

export interface Scenario {
  results?: Record<string, unknown>;
  localStorage?: Record<string, string>;
  confirm?: boolean;
  run: (d: Driver) => Promise<void>;
}

export const NOW = Date.UTC(2026, 0, 1, 12, 0, 0);

/** The page globals (lexical and functions) both sides read, so a twin gets them resolved from the page. */
export const PAGE_NAMES = [
  'activeTab',
  'cachedProjectTreeAll',
  'openSessions',
  'filePanelState',
  'searchInput',
  'memoryContent',
  'memoryViewer',
  'placeholder',
  'terminalArea',
  'planViewer',
  'statsViewer',
  'settingsViewer',
  'processViewer',
  'jsonlViewer',
  'ICONS',
  'starIconSvg',
  'fileIconHtml',
  'formatDate',
  'projectEditorStorageKey',
  'fileTabsKey',
  'storedEditorTabs',
  'closeFileInEditors',
  'showContextMenu',
  'openUnsupportedFile',
  'remapFileActionPath',
  'EditorTabs',
  'ViewerPanel',
  'editorProjectName',
  'hideProjectChrome',
  'PROJECT_WINDOW',
];

/** The page's markup the scripts look up (index.html's), with the other viewers of the main area. */
export function pageHtml(scripts: string[] = []): string {
  return `<!doctype html><html><body>
<div id="sidebar-tabs"><button class="sidebar-tab" data-tab="sessions">Sessions</button><button class="sidebar-tab" data-tab="memory">Files</button></div>
<input id="search-input" value="">
<select id="files-filter-select" class="session-filter-select"><option value="all">All files</option><option value="agents">Agent files</option><option value="opened">Opened files</option></select>
<div id="memory-content"></div>
<div id="placeholder" style="display:block"></div>
<div id="terminal-area" style="display:block"></div>
<div id="plan-viewer" style="display:block"></div>
<div id="stats-viewer" style="display:block"></div>
<div id="memory-viewer" style="display:none"></div>
<div id="settings-viewer" style="display:block"></div>
<div id="process-viewer" style="display:block"></div>
<div id="jsonl-viewer" style="display:block"></div>
${scripts.map((src) => `<script src="${src}"></script>`).join('\n')}
</body></html>`;
}

/**
 * What the page's other scripts give files-view.js and note-panel.js (app.js'
 * lexical globals, the viewers, the context menu...), recorded instead of run.
 * Runs in the page before the code under test, on both sides.
 */
export const PAGE_STUBS = `
window.__effects = [];
window.__menu = [];
window.__tabs = {};
window.__panels = [];
window.__closeResult = true;
window.__unsupported = false;
window.__dirty = false;
window.__log = (what, detail) => window.__effects.push({ what, detail });
let activeTab = 'memory';
let cachedProjectTreeAll = { projects: [
  { id: 'p1', name: 'Demo shop', root: '/work/demo/shop', folders: [{ path: '/work/demo/shop-docs' }] },
  { id: 'p2', name: 'Blog', root: '/work/demo/blog' },
] };
const openSessions = new Map([['s1', {}]]);
const filePanelState = new Map([['s2', {}]]);
const searchInput = document.getElementById('search-input');
const memoryContent = document.getElementById('memory-content');
const memoryViewer = document.getElementById('memory-viewer');
const placeholder = document.getElementById('placeholder');
const terminalArea = document.getElementById('terminal-area');
const planViewer = document.getElementById('plan-viewer');
const statsViewer = document.getElementById('stats-viewer');
const settingsViewer = document.getElementById('settings-viewer');
const processViewer = document.getElementById('process-viewer');
const jsonlViewer = document.getElementById('jsonl-viewer');
const PROJECT_WINDOW = null;
const ICONS = new Proxy({}, { get: (_t, name) => size => '<i class="icon-' + String(name) + '-' + size + '"></i>' });
function starIconSvg(on, size) { return '<i class="star-' + on + '-' + size + '"></i>'; }
function fileIconHtml(name) { return '<i class="file-icon-' + name + '"></i>'; }
function formatDate(date) { return 'date:' + date.toISOString(); }
function projectEditorStorageKey(id, inWindow) { return 'editorTabs:project:' + id + (inWindow ? ':window' : ''); }
function fileTabsKey(id) { return 'editorTabs:session:' + id; }
function storedEditorTabs(key) { return window.__tabs[key] || []; }
function editorProjectName(path) { return path.startsWith('/work/demo/blog') ? 'Blog' : ''; }
async function closeFileInEditors(filePath, keys) {
  window.__log('closeFileInEditors', { filePath, keys });
  for (const key of keys) if (window.__tabs[key]) window.__tabs[key] = window.__tabs[key].filter(t => t.path !== filePath);
  return window.__closeResult;
}
function showContextMenu(items, position) {
  window.__menu = items;
  window.__log('showContextMenu', { items: items.length, position });
  return { remove() { window.__log('menu.remove', {}); } };
}
async function openUnsupportedFile(result, filePath) { window.__log('openUnsupportedFile', { result, filePath }); return window.__unsupported; }
function remapFileActionPath(path, change) { return path === change.from ? change.to || null : path; }
function hideProjectChrome() { window.__log('hideProjectChrome', {}); }
class ViewerPanel {
  constructor(host, options) {
    this.host = host; this.options = options; this.filePath = ''; this.previewMode = !!window.__preview;
    this.toolbar = { el: document.createElement('div') };
    host.appendChild(this.toolbar.el);
    this.editorView = { focus: () => window.__log('editorView.focus', {}), requestMeasure: () => window.__log('editorView.requestMeasure', {}) };
    window.__panels.push(this);
    window.__log('ViewerPanel.new', { host: host.className || host.id, options: Object.keys(options).sort() });
  }
  open(title, filePath, content, read) { this.filePath = filePath; window.__log('ViewerPanel.open', { title, filePath, content, read }); }
  goToLocation(line, column) { window.__log('goToLocation', { path: this.filePath, line, column }); }
  isDirty() { return window.__dirty; }
  async flush() { window.__log('ViewerPanel.flush', { path: this.filePath }); }
  destroy() { window.__log('ViewerPanel.destroy', { path: this.filePath }); }
}
class EditorTabs {
  constructor(host, options) {
    this.host = host; this.options = options; this.tabs = [];
    window.__editorTabs = this;
    window.__log('EditorTabs.new', { host: host.id, storageKey: options.storageKey, options: Object.keys(options).sort() });
  }
  find(path) { return this.tabs.find(t => t.path === path); }
  add(path) {
    let tab = this.find(path);
    if (!tab) { tab = { path, loaded: false, panel: new ViewerPanel(document.createElement('div'), {}) }; tab.panel.filePath = path; this.tabs.push(tab); }
    window.__log('tabs.add', { path });
    return tab;
  }
  fill(tab, content, result) { tab.loaded = true; window.__log('tabs.fill', { path: tab.path, content, result }); }
  activate(tab) { window.__log('tabs.activate', { path: tab.path }); if (this.options.onActivate) this.options.onActivate(tab); }
  remove(tab, options) { this.tabs = this.tabs.filter(t => t !== tab); window.__log('tabs.remove', { path: tab.path, options: options || null }); }
  lastUsed() { return this.tabs[this.tabs.length - 1] || window.__lastUsed || null; }
  async relocate(tab, next) { window.__log('tabs.relocate', { from: tab.path, to: next }); tab.path = next; }
}
document.querySelectorAll('.sidebar-tab').forEach(tab => tab.addEventListener('click', () => window.__log('tab click', { tab: tab.dataset.tab })));
`;

const VIEWERS = ['placeholder', 'terminal-area', 'plan-viewer', 'stats-viewer', 'memory-viewer', 'settings-viewer', 'process-viewer', 'jsonl-viewer'];

const STORAGE_KEYS = ['files.filter', 'editorTabs:files', 'notePanelBounds', 'markdownPreviewMode', 'notePreviewMode'];

type Plain = (value: unknown) => unknown;

/** Run `scenario` on `env` (the legacy page, or the twin) and return its steps. */
export async function playScenario(env: Env, scenario: Scenario, plain: Plain, roots: string[]): Promise<unknown[]> {
  const steps: unknown[] = [];
  const effects = (): unknown[] => list(plain(list(env.window.__effects).splice(0)));
  const transfer: Transfer = { data: new Map(), types: [] };
  const d: Driver = {
    env,
    call: (name, ...args) => env.run((win) => callPage(win, name, ...args)),
    click: async (selector) => {
      await env.click(selector);
    },
    change: async (selector, value) => {
      await env.change(selector, value);
    },
    clickWith: async (selector, init) => {
      await env.dispatch(selector, 'click', { button: 0, ...init }, 'MouseEvent');
    },
    contextMenu: async (selector) => {
      await env.dispatch(selector, 'contextmenu', { clientX: 12, clientY: 34 }, 'MouseEvent');
    },
    drag: async (selector, type, init = {}) => {
      await env.run((win) => {
        const el = element(win.document.querySelector(selector));
        const event = new win.Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'dataTransfer', { value: dataTransferOf(transfer, init) });
        Object.defineProperty(event, 'clientY', { value: init.clientY ?? 0 });
        el.dispatchEvent(event);
      });
    },
    windowEvent: async (type, init) => {
      await env.run((win) => {
        win.dispatchEvent(Object.assign(new win.Event(type), init || {}));
      });
    },
    tick: (ms) => env.tick(ms),
    evalPage: (code) => env.eval(code),
    setResult: (method, result) => {
      env.fake.setResult(method, result);
    },
    pick: async (label) => {
      const items = jsonList(env.window.__menu);
      const item = items.find((i) => i.label === label);
      if (!item) throw new Error(`files fixtures: no menu item "${label}"`);
      await env.run(() => callPage(item, 'onClick'));
    },
    menu: () => list(plain(JSON.parse(JSON.stringify(env.window.__menu)))),
    snap: (label) => {
      const storage: Record<string, string | null> = {};
      for (const key of STORAGE_KEYS) storage[key] = env.window.localStorage.getItem(key);
      steps.push({
        label,
        html: roots.map((root) => (env.window.document.querySelector(root) ? env.html(root) : null)),
        filterSelect: env.html('#files-filter-select'),
        sidebarTab: env.html('#sidebar-tabs'),
        viewers: Object.fromEntries(VIEWERS.map((id) => [id, element(env.window.document.getElementById(id)).style.display])),
        storage,
        effects: effects(),
        calls: plain(env.fake.take()),
        dialogs: plain(env.dialogs.splice(0)),
        console: plain(env.console.splice(0)),
        menu: d.menu(),
      });
    },
    record: (label, value) => {
      steps.push({ label, value: plain(value) });
    },
  };
  await scenario.run(d);
  return steps;
}
