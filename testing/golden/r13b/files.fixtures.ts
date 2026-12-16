// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the sidebar's Files tab (legacy/files-view.js over files-list.js)
// and the project note panel (legacy/note-panel.js) are captured and compared
// with: made-up demo files and the steps to drive them, written once against
// an abstract Driver. The legacy captures (files.capture.test.ts,
// note.capture.test.ts) run them on the legacy scripts and write the goldens;
// the TypeScript twins (src/renderer/views/files/*.golden.test.tsx) run the
// same steps and must match them.
/// <reference lib="dom" />

/** The environment the golden harness gives (createEnv + interactions); only what the steps use. */
export interface Env {
  window: Window & Record<string, unknown>;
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
  run<T>(fn: (win: Window & Record<string, unknown>) => T): Promise<T>;
}

export interface Driver {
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
  'activeTab', 'cachedProjectTreeAll', 'openSessions', 'filePanelState', 'searchInput', 'memoryContent', 'memoryViewer',
  'placeholder', 'terminalArea', 'planViewer', 'statsViewer', 'settingsViewer', 'processViewer', 'jsonlViewer',
  'ICONS', 'starIconSvg', 'fileIconHtml', 'formatDate', 'projectEditorStorageKey', 'fileTabsKey', 'storedEditorTabs',
  'closeFileInEditors', 'showContextMenu', 'openUnsupportedFile', 'remapFileActionPath', 'EditorTabs', 'ViewerPanel',
  'editorProjectName', 'hideProjectChrome', 'PROJECT_WINDOW',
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
${scripts.map(src => `<script src="${src}"></script>`).join('\n')}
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
  const effects = (): unknown[] => plain((env.window.__effects as unknown[]).splice(0)) as unknown[];
  const transfer = { data: new Map<string, string>(), types: [] as string[] };
  const d: Driver = {
    env,
    call: (name, ...args) => env.run(win => (win[name] as (...a: unknown[]) => unknown)(...args)),
    click: async selector => { await env.click(selector); },
    change: async (selector, value) => { await env.change(selector, value); },
    clickWith: async (selector, init) => { await env.dispatch(selector, 'click', { button: 0, ...init }, 'MouseEvent'); },
    contextMenu: async selector => { await env.dispatch(selector, 'contextmenu', { clientX: 12, clientY: 34 }, 'MouseEvent'); },
    drag: async (selector, type, init = {}) => {
      await env.run((win) => {
        const el = win.document.querySelector(selector) as Element;
        const event = new (win as unknown as { Event: typeof Event }).Event(type, { bubbles: true, cancelable: true });
        const dataTransfer = {
          setData: (key: string, value: string) => { transfer.data.set(key, value); if (!transfer.types.includes(key)) transfer.types.push(key); },
          getData: (key: string) => transfer.data.get(key) ?? '',
          get types() { return init.types ?? transfer.types; },
          effectAllowed: 'none',
          dropEffect: 'none',
        };
        Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
        Object.defineProperty(event, 'clientY', { value: init.clientY ?? 0 });
        el.dispatchEvent(event);
      });
    },
    windowEvent: async (type, init) => {
      await env.run((win) => { win.dispatchEvent(Object.assign(new (win as unknown as { Event: typeof Event }).Event(type), init || {})); });
    },
    tick: ms => env.tick(ms),
    evalPage: code => env.eval(code),
    setResult: (method, result) => { env.fake.setResult(method, result); },
    pick: async (label) => {
      const items = env.window.__menu as Array<Record<string, unknown>>;
      const item = items.find(i => i.label === label);
      if (!item) throw new Error(`files fixtures: no menu item "${label}"`);
      await env.run(() => (item.onClick as () => void)());
    },
    menu: () => plain(JSON.parse(JSON.stringify(env.window.__menu))) as unknown[],
    snap: (label) => {
      const storage: Record<string, string | null> = {};
      for (const key of STORAGE_KEYS) storage[key] = env.window.localStorage.getItem(key);
      steps.push({
        label,
        html: roots.map(root => (env.window.document.querySelector(root) ? env.html(root) : null)),
        filterSelect: env.html('#files-filter-select'),
        sidebarTab: env.html('#sidebar-tabs'),
        viewers: Object.fromEntries(VIEWERS.map(id => [id, (env.window.document.getElementById(id) as HTMLElement).style.display])),
        storage,
        effects: effects(),
        calls: plain(env.fake.take()),
        dialogs: plain(env.dialogs.splice(0)),
        console: plain(env.console.splice(0)),
        menu: d.menu(),
      });
    },
    record: (label, value) => { steps.push({ label, value: plain(value) }); },
  };
  await scenario.run(d);
  return steps;
}

// --- demo data ---

const T = Date.UTC(2025, 11, 30, 10, 0, 0);
const file = (filePath: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  filePath, filename: filePath.split('/').pop(), displayPath: filePath.split('/').slice(0, -1).join('/') + '/', modified: T, exists: true, ...extra,
});

const AGENTS = {
  global: { files: [file('/home/demo/.claude/CLAUDE.md', { displayPath: '~/.claude' })] },
  projects: [
    { folder: '-work-demo-shop', projectPath: '/work/demo/shop', shortName: 'demo/shop', files: [
      file('/work/demo/shop/CLAUDE.md'), file('/work/demo/shop/AGENTS.md'), file('/work/demo/shop/schedule-nightly.md'),
    ] },
    { folder: '-work-demo-api', projectPath: '/work/demo/api', shortName: 'demo/api', files: [file('/work/demo/api/CLAUDE.md')] },
  ],
};

interface OpenedState { opened: Record<string, unknown>[]; pinned: Record<string, unknown>[]; pinnedProjects: string[] }

const initialOpened = (): OpenedState => ({
  opened: [
    file('/work/demo/notes/todo.txt'), file('/work/demo/shop/CLAUDE.md'), file('/work/demo/blog/post.md'),
    file('/tmp/demo/gone.md', { exists: false }),
  ],
  pinned: [file('/work/demo/blog/post.md'), file('/work/demo/notes/todo.txt')],
  pinnedProjects: ['-work-demo-shop'],
});

/** A fake main process: the lists, changed by the calls the tab makes. */
function filesApi(extra: Record<string, unknown> = {}, state: OpenedState = initialOpened()): Record<string, unknown> {
  const snapshot = (): OpenedState => JSON.parse(JSON.stringify(state)) as OpenedState;
  const move = <T>(list: T[], item: T, to: number): void => { list.splice(list.indexOf(item), 1); list.splice(to, 0, item); };
  return {
    getMemories: () => Promise.resolve(JSON.parse(JSON.stringify(AGENTS))),
    getOpenedFiles: () => Promise.resolve(snapshot()),
    listDrafts: () => Promise.resolve([]),
    getDraft: () => null,
    readFileForPanel: (filePath: string) => Promise.resolve(filePath.includes('gone') || filePath.includes('binary')
      ? { ok: false, error: 'Not found' } : { ok: true, content: `# ${filePath}\n`, mtime: 1 }),
    setFilePinned: (filePath: string, pinned: boolean) => {
      state.pinned = state.pinned.filter(f => f.filePath !== filePath);
      if (pinned) state.pinned.push(state.opened.find(f => f.filePath === filePath) || file(filePath));
      return Promise.resolve(snapshot());
    },
    movePinnedFile: (filePath: string, to: number) => {
      const item = state.pinned.find(f => f.filePath === filePath);
      if (item) move(state.pinned, item, to);
      return Promise.resolve(snapshot());
    },
    setFilesProjectPinned: (key: string, pinned: boolean) => {
      state.pinnedProjects = state.pinnedProjects.filter(k => k !== key);
      if (pinned) state.pinnedProjects.push(key);
      return Promise.resolve(snapshot());
    },
    movePinnedFilesProject: (key: string, to: number) => {
      move(state.pinnedProjects, key, to);
      return Promise.resolve(snapshot());
    },
    removeOpenedFile: (filePath: string) => {
      state.opened = state.opened.filter(f => f.filePath !== filePath);
      state.pinned = state.pinned.filter(f => f.filePath !== filePath);
      return Promise.resolve(snapshot());
    },
    openFileWindow: () => Promise.resolve(true),
    saveMemory: () => Promise.resolve({ ok: true }),
    saveFileForPanel: () => Promise.resolve({ ok: true }),
    revealFile: () => Promise.resolve(),
    ...extra,
  };
}

const row = (filePath: string): string => `.memory-item[data-filepath="${filePath}"]`;
const LIST = '#memory-content';
const SELECT = '#files-filter-select';
const todo = '/work/demo/notes/todo.txt';
const post = '/work/demo/blog/post.md';
const shopClaude = '/work/demo/shop/CLAUDE.md';
const shopAgents = '/work/demo/shop/AGENTS.md';
const apiClaude = '/work/demo/api/CLAUDE.md';

export const FILES_SCENARIOS: Record<string, () => Scenario> = {
  'empty-states': () => ({
    results: filesApi({ getMemories: () => Promise.resolve(null), getOpenedFiles: () => Promise.resolve(null) }),
    run: async d => {
      await d.call('loadFiles');
      d.snap('nothing loaded: the empty tab');
      await d.change(SELECT, 'agents');
      d.snap('agent files, none');
      await d.change(SELECT, 'opened');
      d.snap('opened files, none');
      await d.change(SELECT, 'bogus');
      d.snap('a value that is not offered goes back to all');
      d.evalPage("searchInput.value = 'nothing here'");
      await d.call('renderFiles', new Set<string>());
      d.snap('a search with no match');
    },
  }),
  'saved-filter-is-restored': () => ({
    results: filesApi(),
    localStorage: { 'files.filter': 'opened' },
    run: async d => {
      d.snap('the combo shows the saved filter');
      await d.call('loadFiles');
      d.snap('opened files grouped by project');
    },
  }),
  'sections': () => ({
    results: filesApi(),
    run: async d => {
      await d.call('loadFiles');
      d.snap('all files: pinned project first, then the others, Opened with its project names');
      await d.change(SELECT, 'agents');
      d.snap('agent files');
      await d.change(SELECT, 'opened');
      d.snap('opened files');
      await d.change(SELECT, 'all');
      d.snap('all files again');
    },
  }),
  'collapsed-groups': () => ({
    results: filesApi(),
    run: async d => {
      await d.call('loadFiles');
      await d.click(`${LIST} .project-group .project-header`);
      d.snap('first group closed');
      await d.call('renderFiles');
      d.snap('still closed after a redraw');
      await d.click(`${LIST} .project-group .project-header`);
      d.snap('opened again');
    },
  }),
  'search': () => ({
    results: filesApi(),
    run: async d => {
      await d.call('loadFiles');
      d.evalPage("searchInput.value = 'agents'");
      await d.call('renderFiles', new Set([shopAgents, apiClaude]));
      d.snap('a search narrows every section');
      d.evalPage("window.__tabs['editorTabs:project:p1'] = [{ path: '/work/demo/shop/src/index.ts', data: {} }]");
      d.evalPage("searchInput.value = 'index'");
      await d.call('renderFiles', new Set<string>());
      d.snap('an open file is found by its path');
      await d.call('loadFiles', { keepSearch: true });
      d.snap('a reload keeps the search');
      await d.call('loadFiles');
      d.snap('a new visit starts without a search');
    },
  }),
  'selection': () => ({
    results: filesApi(),
    run: async d => {
      await d.call('loadFiles');
      await d.clickWith(row(shopClaude), { ctrlKey: true });
      d.snap('ctrl+click selects a row');
      await d.clickWith(row(apiClaude), { metaKey: true });
      d.snap('cmd+click adds another');
      await d.clickWith(row(shopClaude), { ctrlKey: true });
      d.snap('and takes one out');
      await d.clickWith(row(shopAgents), { shiftKey: true });
      d.snap('shift+click selects a range');
      await d.contextMenu(row(shopAgents));
      d.snap('context menu of the selection');
      await d.pick('Clear selection');
      d.snap('selection cleared');
      await d.clickWith(row(shopClaude), { ctrlKey: true });
      await d.clickWith(row(shopAgents), { ctrlKey: true });
      await d.click('.files-selection-open');
      d.snap('Open: each selected file in a tab, the first one in front');
      await d.clickWith(row(shopClaude), { ctrlKey: true });
      await d.clickWith(row(shopAgents), { ctrlKey: true });
      await d.contextMenu(row(shopAgents));
      await d.pick('Open 2 files in new windows');
      d.snap('each in a window');
      await d.clickWith(row(shopClaude), { ctrlKey: true });
      await d.click('.files-selection-clear');
      d.snap('Clear button');
      await d.clickWith(row(shopClaude), { ctrlKey: true });
      await d.click(row(shopAgents));
      d.snap('a plain click clears and opens');
    },
  }),
  'open-in-viewer': () => ({
    results: filesApi(),
    run: async d => {
      await d.call('loadFiles');
      await d.click(row(todo));
      d.snap('click opens the file in the main area editor');
      await d.click(row(todo));
      d.snap('the file is open already: no second read');
      await d.click(row(shopClaude));
      d.snap('a second file, a tab of its own');
      d.evalPage('window.__unsupported = false');
      await d.click(row('/tmp/demo/gone.md'));
      d.snap('a missing file offers to remove it');
      d.evalPage('window.__tabs = {}');
      await d.call('openFileHere', '/work/demo/notes/binary.bin');
      d.snap('a file that cannot be read: an alert');
      d.evalPage('window.__unsupported = true');
      await d.call('openFileHere', '/work/demo/notes/binary.bin');
      d.snap('a file the viewer shows another way');
      d.evalPage('window.__unsupported = false');
      d.setResult('getDraft', () => ({ base: 'old text' }));
      await d.call('openFileHere', '/work/demo/notes/binary.bin');
      d.snap('unsaved text of a file that is gone is still shown');
      await d.call('openFileHere', todo, { line: 3, column: 4 });
      d.snap('go to a location');
    },
  }),
  'pin-and-order': () => ({
    results: filesApi(),
    run: async d => {
      await d.call('loadFiles');
      await d.click(`${row(shopClaude)} .files-pin-btn`);
      d.snap('pin an agent file');
      await d.click(`${row(shopClaude)} .files-pin-btn`);
      d.snap('unpin it');
      await d.contextMenu(row(todo));
      d.snap('file menu of a pinned file');
      await d.pick('Move up');
      d.snap('moved up');
      await d.contextMenu(row(post));
      await d.pick('Move down');
      d.snap('moved down');
      await d.contextMenu(row(todo));
      await d.pick('Unpin');
      d.snap('unpinned from the menu');
      await d.click('.files-project-pin');
      d.snap('unpin the pinned project');
      await d.contextMenu('.files-project-pin');
      d.snap('menu of an unpinned project group');
      await d.pick('Pin project to the top');
      d.snap('pinned again from the menu');
      await d.contextMenu('.files-project-pin');
      await d.pick('Unpin project');
      d.snap('and unpinned from the menu');
      d.setResult('setFilePinned', () => Promise.reject(new Error('Disk is full')));
      await d.click(`${row(shopClaude)} .files-pin-btn`);
      d.snap('an error is alerted');
      d.setResult('setFilesProjectPinned', () => Promise.reject(new Error('')));
      await d.click('.files-project-pin');
      d.snap('an error with no message');
    },
  }),
  'drag-pinned': () => ({
    results: filesApi(),
    run: async d => {
      await d.call('loadFiles');
      d.snap('two pinned files');
      await d.drag(row(post), 'dragstart');
      d.snap('dragging');
      await d.drag(row(todo), 'dragover', { clientY: 10 });
      d.snap('over the lower half of the other');
      await d.drag(row(todo), 'dragleave');
      await d.drag(row(todo), 'drop', { clientY: 10 });
      d.snap('dropped after it');
      await d.drag(row(post), 'dragend');
      d.snap('drag ended');
      await d.drag(row(post), 'dragstart');
      await d.drag(row(todo), 'dragover', { clientY: 0, types: ['text/plain'] });
      await d.drag(row(todo), 'drop', { clientY: 0, types: ['text/plain'] });
      d.snap('a foreign drag is ignored');
    },
  }),
  // A pinned project's group is dragged by its header onto another of its kind (only one is pinned here: dropping on itself moves nothing).
  'drag-pinned-project': () => ({
    results: filesApi(),
    run: async d => {
      await d.call('loadFiles');
      d.snap('a pinned project');
      await d.drag(`${LIST} .files-pinned-project .project-header`, 'dragstart');
      d.snap('dragging its header');
      await d.drag(`${LIST} .files-pinned-project`, 'dragover', { clientY: 10 });
      d.snap('over the group');
      await d.drag(`${LIST} .files-pinned-project`, 'dragleave');
      d.snap('left it');
      await d.drag(`${LIST} .files-pinned-project`, 'dragover', { clientY: 10 });
      await d.drag(`${LIST} .files-pinned-project`, 'drop', { clientY: 10 });
      d.snap('dropped on itself');
      await d.drag(`${LIST} .files-pinned-project .project-header`, 'dragend');
      d.snap('drag ended');
      await d.drag(`${LIST} .files-pinned-project`, 'dragover', { clientY: 0, types: ['text/plain'] });
      d.snap('a foreign drag is ignored');
    },
  }),
  'remove-and-close': () => ({
    results: filesApi(),
    run: async d => {
      await d.call('loadFiles');
      d.evalPage("window.__tabs['editorTabs:files'] = [{ path: '/work/demo/notes/todo.txt', data: {} }]");
      await d.windowEvent('editor-tabs-changed');
      await d.tick(1);
      d.snap('an open file has a Close button');
      await d.click(`${row(shopClaude)} .files-remove-btn`);
      d.snap('Remove from list of an unpinned dropped file');
      await d.click(`${row(post)} .files-remove-btn`);
      d.snap('a pinned file asks first');
      await d.click(`${row(todo)} .files-remove-btn`);
      d.snap('Close of an open pinned file');
      d.evalPage('window.__closeResult = false');
      await d.click(`${row(todo)} .files-remove-btn`);
      d.snap('close refused by an editor');
    },
  }),
  'remove-declined': () => ({
    results: filesApi(),
    confirm: false,
    run: async d => {
      await d.call('loadFiles');
      await d.click(`${row(post)} .files-remove-btn`);
      d.snap('the user declines');
      await d.click(row('/tmp/demo/gone.md'));
      d.snap('declines to remove a missing file');
    },
  }),
  'missing-pinned': () => ({
    results: filesApi({}, {
      opened: [],
      pinned: [file('/tmp/demo/lost.md', { exists: false })],
      pinnedProjects: [],
    }),
    run: async d => {
      await d.call('loadFiles');
      d.snap('a pinned file that is gone');
      await d.click(row('/tmp/demo/lost.md'));
      d.snap('offers to unpin it');
    },
  }),
  'unsaved-changes': () => ({
    results: filesApi({
      listDrafts: () => Promise.resolve([
        { filePath: '/work/demo/shop/notes.md', updatedAt: T + 60_000, exists: true },
        { filePath: '/work/demo/gone/ghost.md', updatedAt: T + 120_000, exists: false },
      ]),
    }),
    run: async d => {
      await d.call('loadFiles');
      d.snap('the unsaved files come first, the tab has a dot');
      d.setResult('listDrafts', () => Promise.resolve([]));
      await d.windowEvent('viewer-drafts-changed');
      await d.tick(500);
      d.snap('drafts changed: the group goes');
      d.setResult('listDrafts', () => Promise.resolve(null));
      await d.windowEvent('viewer-drafts-changed');
      await d.tick(500);
      d.snap('a failed read keeps the list');
      d.evalPage("searchInput.value = 'x'");
      d.setResult('listDrafts', () => Promise.resolve([{ filePath: '/work/demo/shop/notes.md', updatedAt: T, exists: true }]));
      await d.windowEvent('viewer-drafts-changed');
      await d.tick(500);
      await d.call('renderFiles', new Set([shopAgents]));
      d.snap('a search hides the unsaved files');
    },
  }),
  'open-files-follow-the-editors': () => ({
    results: filesApi(),
    run: async d => {
      await d.call('loadFiles');
      d.evalPage("window.__tabs['editorTabs:project:p1'] = [{ path: '/work/demo/shop/src/index.ts', data: {} }, { path: '/work/demo/shop-docs/guide.md', data: { projectId: 'p1' } }]");
      d.evalPage("window.__tabs['editorTabs:session:s1'] = [{ path: '/elsewhere/loose.txt', data: null }]");
      await d.windowEvent('editor-tabs-changed');
      await d.tick(1);
      d.snap('files with a tab in an editor are listed');
      await d.change(SELECT, 'opened');
      d.snap('grouped by project under Opened files');
      d.evalPage("delete window.__tabs['editorTabs:session:s1']");
      await d.windowEvent('storage', { key: 'editorTabs:project:p1' });
      await d.tick(1);
      d.snap('a storage event of another window redraws');
      await d.windowEvent('storage', { key: 'unrelated' });
      await d.tick(1);
      d.snap('an unrelated key does not');
      d.evalPage("activeTab = 'sessions'");
      d.evalPage("window.__tabs['editorTabs:project:p2'] = [{ path: '/work/demo/blog/new.md', data: {} }]");
      await d.windowEvent('editor-tabs-changed');
      await d.tick(1);
      d.snap('nothing is drawn while another tab is in front');
    },
  }),
  'dropped-files': () => ({
    results: filesApi({
      addOpenedFiles: (paths: string[]) => Promise.resolve({
        opened: [file(paths[0])], pinned: [], pinnedProjects: [],
        added: paths.filter(p => !p.includes('bad')), rejected: paths.filter(p => p.includes('bad')).map(p => ({ filePath: p, reason: 'Not a file' })),
      }),
    }),
    run: async d => {
      await d.call('openDroppedFiles', [], 'here');
      d.snap('nothing dropped');
      await d.call('openDroppedFiles', ['/drop/a.md', '/drop/b.md'], 'here');
      d.snap('two files, in tabs of the Files tab');
      d.evalPage("activeTab = 'sessions'");
      await d.change(SELECT, 'agents');
      await d.call('openDroppedFiles', ['/drop/c.md'], 'here');
      d.snap('another tab in front: the Files tab is brought forward and the filter is All');
      await d.call('openDroppedFiles', ['/drop/d.md', '/drop/bad.md'], 'window');
      d.snap('one rejected, the other in a window');
      d.setResult('addOpenedFiles', () => Promise.resolve(null));
      await d.call('openDroppedFiles', ['/drop/e.md'], 'here');
      d.snap('no answer');
      d.setResult('addOpenedFiles', () => Promise.reject(new Error('')));
      await d.call('openDroppedFiles', ['/drop/e.md'], 'here');
      d.snap('an error');
      d.setResult('addOpenedFiles', () => Promise.resolve({ opened: [], pinned: [], added: [], rejected: [{ filePath: '/drop/bad.md', reason: 'Not a file' }] }));
      await d.call('openDroppedFiles', ['/drop/bad.md'], 'here');
      d.snap('all rejected');
      d.setResult('openFileWindow', () => Promise.resolve(false));
      await d.call('openFileInWindow', '/drop/gone.md');
      d.snap('a window for a file that is gone');
      d.setResult('openFileWindow', () => Promise.reject(new Error('No window')));
      await d.call('openFileInWindow', '/drop/gone.md');
      d.snap('a window that fails');
    },
  }),
  'editor-wiring': () => ({
    results: filesApi(),
    localStorage: { 'editorTabs:files': '[]' },
    run: async d => {
      d.evalPage("window.__lastUsed = { path: '/work/demo/notes/todo.txt', loaded: false }");
      await d.call('restoreFilesEditor');
      d.snap('the files open at the last close come back');
      d.evalPage("document.getElementById('placeholder').style.display = 'none'");
      await d.call('restoreFilesEditor');
      d.snap('nothing is restored over another view');
      await d.call('loadFiles');
      const driver = (code: string): unknown => d.evalPage(code);
      const panelOptions = "window.__editorTabs.options.createPanel(document.createElement('div'), { panel: { filePath: '/p', isDirty: () => window.__dirty, flush: async () => window.__log('flush', {}) } }, { shared: 1 })";
      driver(`${panelOptions}; window.__panels.at(-1).options.onSave('/work/demo/shop/CLAUDE.md', 'agent text', {})`);
      await d.tick(0);
      driver(`window.__panels.at(-1).options.onSave('/work/demo/shop/CLAUDE.md', 'agent text', { create: true })`);
      driver(`window.__panels.at(-1).options.onSave('/work/demo/notes/todo.txt', 'text', {})`);
      driver(`window.__panels.at(-1).options.onSave('/work/demo/shop/notes.txt', 'text', {})`);
      d.snap('saves: agent markdown, create, other files');
      driver(`window.__panels.at(-1).options.openFile('/work/demo/notes/todo.txt', { line: 2, column: 1 })`);
      await d.tick(0);
      driver(`window.__panels.at(-1).options.onPopOut()`);
      await d.tick(0);
      d.evalPage('window.__dirty = true');
      driver(`window.__panels.at(-1).options.onPopOut()`);
      await d.tick(0);
      d.snap('go to definition, pop out (saved first when dirty)');
      driver(`window.__editorTabs.options.onSelect({ path: '/work/demo/notes/todo.txt' })`);
      d.record('project name', driver("window.__editorTabs.options.projectName({ path: '/work/demo/blog/post.md' })"));
      driver(`window.__editorTabs.options.onActivate(null)`);
      driver(`window.__editorTabs.options.onActivate({ path: '/work/demo/shop/CLAUDE.md' })`);
      d.snap('tab callbacks');
      driver(`window.__editorTabs.options.onEmpty()`);
      d.snap('the last file closed: the placeholder returns');
      driver(`window.__editorTabs.options.onEmpty()`);
      d.snap('and once is enough');
    },
  }),
  'file-actions': () => ({
    results: filesApi(),
    run: async d => {
      await d.call('openFileHere', todo);
      await d.call('openFileHere', shopClaude);
      await d.call('applyFilesViewFileAction', { from: todo, to: '/work/demo/notes/todo-renamed.txt' });
      d.snap('a rename moves the tab');
      await d.call('applyFilesViewFileAction', { from: shopClaude, to: null });
      d.snap('a trashed file closes its tab');
    },
  }),
};

// --- the project note panel ---

const project = { id: 'p1', name: 'Demo shop' };
const NOTE_API = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  focusProjectWindow: () => Promise.resolve(false),
  createProjectFile: (id: string) => Promise.resolve({ ok: true, filePath: `/work/demo/${id}/note.md` }),
  readFileForPanel: () => Promise.resolve({ ok: true, content: '# Notes\n', mtime: 3 }),
  saveFileForPanel: () => Promise.resolve({ ok: true }),
  openProjectWindow: () => Promise.resolve(),
  ...extra,
});
const FLOAT = '.note-float';

export const NOTE_SCENARIOS: Record<string, () => Scenario> = {
  'open-first-time': () => ({
    results: NOTE_API(),
    run: async d => {
      await d.call('openProjectNote', project);
      d.snap('the panel opens in the bottom right corner');
      await d.call('openProjectNote', project);
      d.snap('opened again: the editor is focused');
      await d.call('openProjectNote', null);
      d.snap('no project, nothing');
    },
  }),
  'open-where-it-was-left': () => ({
    results: NOTE_API(),
    localStorage: { notePanelBounds: JSON.stringify({ x: 100, y: 50, width: 500, height: 300 }) },
    run: async d => {
      await d.call('openProjectNote', project);
      d.snap('saved bounds');
    },
  }),
  'saved-bounds-fit-the-window': () => ({
    results: NOTE_API(),
    localStorage: { notePanelBounds: JSON.stringify({ x: 5000, y: -20, width: 10, height: 99999 }) },
    run: async d => {
      await d.call('openProjectNote', project);
      d.snap('too big and out of the window: made to fit');
      d.evalPage('window.innerWidth = 400; window.innerHeight = 300');
      await d.windowEvent('resize');
      d.snap('a smaller window keeps the panel inside');
    },
  }),
  'broken-bounds-in-storage': () => ({
    results: NOTE_API(),
    localStorage: { notePanelBounds: 'not json' },
    run: async d => {
      await d.call('openProjectNote', project);
      d.snap('default place');
    },
  }),
  'switch-project-saves-the-first': () => ({
    results: NOTE_API(),
    run: async d => {
      await d.call('openProjectNote', project);
      await d.call('openProjectNote', { id: 'p2', name: 'Blog' });
      d.snap('the first note is saved, the second shown in its place');
    },
  }),
  'preview-mode': () => ({
    results: NOTE_API(),
    run: async d => {
      d.evalPage('window.__preview = true');
      await d.call('openProjectNote', project);
      d.snap('a note shown as a preview is not focused');
    },
  }),
  'note-window-elsewhere': () => ({
    results: NOTE_API({ focusProjectWindow: () => Promise.resolve(true) }),
    run: async d => {
      await d.call('openProjectNote', project);
      d.snap('its window is brought forward, no panel');
      d.setResult('focusProjectWindow', () => Promise.reject(new Error('gone')));
      await d.call('openProjectNote', project);
      d.snap('a failing lookup opens the panel');
    },
  }),
  'read-errors': () => ({
    results: NOTE_API({ createProjectFile: () => Promise.resolve({ ok: false, error: 'No folder' }) }),
    run: async d => {
      await d.call('openProjectNote', project);
      d.snap('cannot create note.md');
      d.setResult('createProjectFile', () => Promise.resolve({ ok: false }));
      await d.call('openProjectNote', project);
      d.snap('cannot create, no reason');
      d.setResult('createProjectFile', () => Promise.reject(new Error('Disk error')));
      await d.call('openProjectNote', project);
      d.snap('create throws');
      d.setResult('createProjectFile', () => Promise.resolve({ ok: true, filePath: '/work/demo/p1/note.md' }));
      d.setResult('readFileForPanel', () => Promise.resolve({ ok: false, error: 'Unreadable' }));
      await d.call('openProjectNote', project);
      d.snap('cannot read note.md');
      d.setResult('readFileForPanel', () => Promise.resolve({ ok: false }));
      await d.call('openProjectNote', project);
      d.snap('cannot read, no reason');
      d.setResult('readFileForPanel', () => Promise.reject(new Error('Read failed')));
      await d.call('openProjectNote', project);
      d.snap('read throws');
    },
  }),
  'save': () => ({
    results: NOTE_API(),
    run: async d => {
      await d.call('openProjectNote', project);
      d.evalPage("window.__result = null; window.__panels[0].options.onSave('/work/demo/p1/note.md', 'hello', { x: 1 }).then(r => { window.__result = r; })");
      await d.tick(0);
      d.record('saved', d.evalPage('window.__result'));
      d.snap('saved through the file panel call');
      d.setResult('saveFileForPanel', () => Promise.resolve({ ok: false, error: 'Read only' }));
      d.evalPage("window.__panels[0].options.onSave('/work/demo/p1/note.md', 'hello', {}).then(r => { window.__result = r; })");
      await d.tick(0);
      d.record('refused', d.evalPage('window.__result'));
      d.setResult('saveFileForPanel', () => Promise.resolve(null));
      d.evalPage("window.__panels[0].options.onSave('/work/demo/p1/note.md', 'hello', {}).then(r => { window.__result = r; })");
      await d.tick(0);
      d.record('no answer', d.evalPage('window.__result'));
      d.setResult('saveFileForPanel', () => Promise.reject(new Error('')));
      d.evalPage("window.__panels[0].options.onSave('/work/demo/p1/note.md', 'hello', {}).then(r => { window.__result = r; })");
      await d.tick(0);
      d.snap('errors are alerted');
    },
  }),
  'close-and-reopen': () => ({
    results: NOTE_API(),
    run: async d => {
      await d.call('openProjectNote', project);
      d.evalPage('window.__panels[0].options.onClose()');
      await d.tick(0);
      d.snap('closed: saved, hidden, bounds kept');
      d.evalPage('window.__panels[0].options.onClose()');
      await d.tick(0);
      d.snap('closing a closed panel does nothing');
      await d.call('openProjectNote', project);
      d.snap('opens again where it was');
      d.evalPage("window.__panels[0].options.onClose()");
      await d.tick(0);
      d.snap('the close button');
    },
  }),
  'pop-out': () => ({
    results: NOTE_API(),
    run: async d => {
      await d.call('openProjectNote', project);
      d.evalPage("window.__panels[0].options.onPopOut()");
      await d.tick(0);
      d.snap('moved to a window of its own');
    },
  }),
  'move-and-resize': () => ({
    results: NOTE_API(),
    run: async d => {
      await d.call('openProjectNote', project);
      const press = async (selector: string, x: number, y: number, button = 0): Promise<void> => {
        await d.env.run((win) => {
          const el = win.document.querySelector(selector) as HTMLElement & { setPointerCapture?: (id: number) => void };
          el.setPointerCapture = () => { /* jsdom has no pointer capture */ };
          const event = new (win as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent('pointerdown', { bubbles: true, cancelable: true, button, clientX: x, clientY: y });
          Object.defineProperty(event, 'pointerId', { value: 1 });
          el.dispatchEvent(event);
        });
      };
      const pointer = async (selector: string, type: string, x: number, y: number): Promise<void> => {
        await d.env.run((win) => {
          const el = win.document.querySelector(selector) as HTMLElement;
          el.dispatchEvent(new (win as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons: type === 'pointermove' ? 1 : 0 }));
        });
      };
      await press('.note-float-bar', 10, 10);
      d.snap('dragging the bar');
      await pointer('.note-float-bar', 'pointermove', 60, 40);
      d.snap('moved');
      await pointer('.note-float-bar', 'pointerup', 60, 40);
      d.snap('released: the place is saved');
      await press('.note-float-resize', 10, 10);
      await pointer('.note-float-resize', 'pointermove', 40, 30);
      await pointer('.note-float-resize', 'pointercancel', 40, 30);
      d.snap('resized, then cancelled');
      await press('.note-float-bar', 10, 10, 2);
      d.snap('a right button does not drag');
    },
  }),
  'unload-flushes': () => ({
    results: NOTE_API(),
    run: async d => {
      await d.call('openProjectNote', project);
      await d.windowEvent('beforeunload');
      d.snap('typing in the last second is written out');
      d.evalPage('window.__panels[0].options.onClose()');
      await d.tick(0);
      d.snap('closed');
      await d.windowEvent('beforeunload');
      d.snap('nothing open: nothing to write');
    },
  }),
  'note-window': () => ({
    results: NOTE_API(),
    run: async d => {
      d.evalPage("window.__body = document.createElement('div'); window.__body.id = 'note-window-body'; document.body.appendChild(window.__body)");
      await d.call('renderNoteWindow', project, d.evalPage('window.__body'));
      d.snap('the window body holds the editor');
      await d.call('renderNoteWindow', project, d.evalPage('window.__body'));
      d.snap('a re-render keeps the editor');
      d.evalPage("window.__body2 = document.createElement('div'); window.__body2.id = 'note-window-body-2'; document.body.appendChild(window.__body2)");
      await d.call('renderNoteWindow', project, d.evalPage('window.__body2'));
      d.snap('a new body takes the same editor');
      await d.call('renderNoteWindow', { id: 'p2', name: 'Blog' }, d.evalPage('window.__body2'));
      d.snap('another project, a new editor');
      await d.windowEvent('beforeunload');
      d.snap('beforeunload flushes the window editor');
    },
  }),
  'note-window-error': () => ({
    results: NOTE_API({ createProjectFile: () => Promise.resolve({ ok: false, error: 'No folder' }) }),
    run: async d => {
      d.evalPage("window.__body = document.createElement('div'); window.__body.id = 'note-window-body'; document.body.appendChild(window.__body)");
      await d.call('renderNoteWindow', project, d.evalPage('window.__body'));
      d.snap('an error in the window');
    },
  }),
  'linked-file-opens-in-a-window': () => ({
    results: NOTE_API(),
    run: async d => {
      await d.call('openProjectNote', project);
      d.evalPage("window.__panels[0].options.openLinked('/work/demo/p1/other.md')");
      await d.tick(0);
      d.snap('a linked file opens in a window of its own');
    },
  }),
};

export { FLOAT };
