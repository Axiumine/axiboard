// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the session file panel (legacy file-panel.js) is captured and
// compared with: made-up demo data and the steps to drive the page's functions
// and its elements, written once. The legacy capture (file-panel.capture.test.ts)
// runs them on the classic script and writes the goldens; the TypeScript twin
// (src/renderer/views/files/file-panel.golden.test.tsx) runs the same steps and
// must match them.
/// <reference lib="dom" />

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

export const NOW = Date.UTC(2026, 0, 15, 10, 0, 0);

// --- The page: what app.js, projects-view.js and the viewers give the panel ---

/**
 * A classic script run in the page after the viewers are installed: the
 * lexical globals and the functions the panel calls (app.js, projects-view.js,
 * icons.js), as recording stand-ins, a viewer and the diff views that draw
 * their state as text, and the browser features jsdom has not (layout).
 */
export const PAGE_STUBS = `/** @noinspection JSUnusedLocalSymbols */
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
window.createUnifiedMergeViewer = (parent, oldContent, newContent, filePath) => fakeDiffView('inline', parent, oldContent, newContent, filePath);
`;

/** The page's lexical globals the TypeScript twin reads by bare name (renderReact's `lexical`). */
export const PAGE_LEXICAL = ['sessionMap', 'openSessions', 'pendingSessions', 'ICONS', 'PICONS', 'showContextMenu'];

/** The files of the demo, by path. */
const FILES: Record<string, string> = {
  '/proj/src/main.js': 'main code',
  '/proj/src/util.js': 'util code',
  '/proj/README.md': 'readme text',
  '/other/notes.txt': 'notes text',
};

/** The demo project's folders, by relative path. */
const LISTINGS: Record<string, unknown[]> = {
  '': [
    { name: 'src', relativePath: 'src', type: 'directory' },
    { name: 'README.md', relativePath: 'README.md', type: 'file', viewable: true },
    { name: 'logo.png', relativePath: 'logo.png', type: 'file', viewable: false },
    { name: 'sock', relativePath: 'sock', type: 'other', viewable: false },
  ],
  src: [
    { name: 'main.js', relativePath: 'src/main.js', type: 'file', viewable: true },
    { name: 'util.js', relativePath: 'src/util.js', type: 'file', viewable: true },
  ],
};

const baseResults = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  readFileForPanel: async (filePath: string) => (filePath in FILES ? { ok: true, content: FILES[filePath] } : { ok: false, error: 'This file is gone.' }),
  readProjectFile: async (root: string, rel: string) => {
    const filePath = `${root}/${rel}`;
    return filePath in FILES ? { ok: true, content: FILES[filePath], filePath } : { ok: false, error: 'Unable to read it.' };
  },
  listProjectDirectory: async (root: string, rel: string) => (root === '/proj' && rel in LISTINGS ? { ok: true, entries: LISTINGS[rel] } : { ok: false, error: 'No such folder.' }),
  saveFileForPanel: async () => ({ ok: true }),
  mcpDiffResponse: async () => true,
  getDraft: () => null,
  ...extra,
});

const setSession = (id: string, projectPath: string): string => `openSessions.set('${id}', { session: { sessionId: '${id}', projectPath: '${projectPath}' }, fitAddon: { fit() { __log.push(['fit', '${id}']); } } });`;

// --- Driving the page ---

export async function playScenario(
  env: Env,
  scenario: Scenario,
  normalize: (element: unknown) => string,
): Promise<unknown[]> {
  const steps: unknown[] = [];
  const win = env.window;
  const page = (code: string) => (win as unknown as { eval(code: string): unknown }).eval(code);
  const log = () => (win.__log as unknown[]).splice(0);
  const storage = () => {
    const out: Record<string, string> = {};
    for (let i = 0; i < win.localStorage.length; i++) {
      const key = win.localStorage.key(i) as string;
      out[key] = win.localStorage.getItem(key) as string;
    }
    return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
  };
  const fn = (name: string) => {
    const f = win[name];
    if (typeof f !== 'function') throw new Error(`fixtures: the page has no ${name}`);
    return f as (...a: unknown[]) => unknown;
  };
  const h: Helpers = {
    env,
    async call(name, ...args) {
      const result = await fn(name)(...args);
      await env.settle();
      return result;
    },
    start(name, ...args) { return Promise.resolve(fn(name)(...args)); },
    snap(label, extra) {
      const area = env.document.getElementById('terminal-area') as HTMLElement;
      steps.push({
        label,
        // The tabs' class counts the EditorTabs made since the module loaded: a window of its own starts at 1.
        html: normalize(area).replace(/editor-tabs-\d+/g, 'editor-tabs-N'),
        calls: env.fake.take(),
        log: log(),
        storage: storage(),
        console: env.console.splice(0),
        errors: env.errors.splice(0).map(error => String(error.message).slice(0, 200)),
        extra: extra ?? null,
      });
    },
    record(label, value) { steps.push({ label, value: JSON.parse(JSON.stringify(value ?? null)) }); },
    page,
    viewer(sessionId, filePath) {
      const panel = page(`(filePanelState.get(${JSON.stringify(sessionId)}).editors.find(${JSON.stringify(filePath)}) || {}).panel || null`);
      return panel as Record<string, unknown> | null;
    },
    lastDiffView() { return page('__views[__views.length - 1]') as { edit(text: string): void }; },
    answer(method, result) { env.fake.setResult(method, result); },
  };
  await scenario.run(h);
  await env.settle();
  steps.push({ label: 'end', calls: env.fake.take(), log: log(), storage: storage(), console: env.console.splice(0), errors: env.errors.splice(0).map(error => String(error.message).slice(0, 200)) });
  return steps;
}

const entry = (relativePath: string) => ({ projectPath: '/proj', relativePath, filePath: `/proj/${relativePath}` });

const init = async (h: Helpers) => { await h.call('initFilePanel'); };

// --- The scenarios ---

export const SCENARIOS: Record<string, () => Scenario> = {
  'init-and-empty': () => ({
    results: baseResults(),
    async run(h) {
      h.snap('before init');
      await init(h);
      h.snap('after init');
      await h.call('switchPanel', 's1');
      h.snap('session shown, nothing open');
      await h.call('setSessionMcpActive', 's1', true);
      h.snap('IDE Emulation on');
      await h.call('switchPanel', 's2');
      h.snap('another session, no IDE Emulation');
      await h.call('switchPanel', null);
      h.snap('no session');
      await h.call('handleClose');
      h.snap('close with no session');
      h.record('globals', { state: h.page('[...filePanelState.keys()]'), current: h.page('currentPanelSessionId'), tabsKey: h.page("fileTabsKey('s1')") });
    },
  }),

  'open-switch-close-files': () => ({
    results: baseResults(),
    async run(h) {
      await init(h);
      await h.call('switchPanel', 's1');
      const first = await h.call('openFileInPanel', 's1', '/proj/src/main.js');
      h.record('first returns a viewer', first !== null);
      h.snap('main.js open');
      await h.call('openFileInPanel', 's1', '/proj/src/util.js', { line: 7, column: 3 });
      h.snap('util.js open, at 7:3');
      (h.viewer('s1', '/proj/src/main.js') as { type(t: string): void }).type('main code edited');
      await h.env.click('.editor-tab');
      h.snap('first tab clicked, main.js edited');
      const again = await h.call('openFileInPanel', 's1', '/proj/src/main.js', { line: 2 });
      h.record('the same viewer comes back', again === h.viewer('s1', '/proj/src/main.js'));
      h.snap('main.js again, at line 2');
      await h.call('switchPanel', 's2');
      h.snap('another session: its panel is empty');
      await h.call('openFileInPanel', 's2', '/other/notes.txt');
      h.snap('another session with its own file');
      await h.call('switchPanel', 's1');
      h.snap('back to the first session');
      await h.call('handleClose');
      h.snap('active file closed');
      await h.call('handleClose');
      await h.env.settle();
      h.snap('last file closed: panel closed');
      await h.call('handleClose');
      h.snap('close with nothing open');
    },
  }),

  'cli-opens-files': () => ({
    results: baseResults(),
    async run(h) {
      await init(h);
      await h.call('switchPanel', 's1');
      await h.env.emit('onMcpOpenFile', 's1', { filePath: '/proj/src/main.js', content: 'main from the CLI', line: 3, column: 2 });
      h.snap('opened by the CLI');
      (h.viewer('s1', '/proj/src/main.js') as { type(t: string): void }).type('typed');
      await h.env.emit('onMcpOpenFile', 's1', { filePath: '/proj/src/main.js', content: 'newer from the CLI', line: 9 });
      h.snap('opened again with unsaved text: kept, moved to the line');
      (h.viewer('s1', '/proj/src/main.js') as { type(t: string): void }).type('main from the CLI');
      await h.env.emit('onMcpOpenFile', 's1', { filePath: '/proj/src/main.js', content: 'newer from the CLI' });
      h.snap('opened again, saved: refilled');
      await h.env.emit('onMcpOpenFile', 's2', { filePath: '/other/notes.txt', content: 'notes' });
      h.snap('opened for a session that is not shown');
      await h.call('switchPanel', 's2');
      h.snap('that session shown');
    },
  }),

  'diffs': () => ({
    results: baseResults(),
    async run(h) {
      await init(h);
      await h.call('switchPanel', 's1');
      await h.env.emit('onMcpOpenDiff', 's1', 'd1', { oldFilePath: '/proj/src/main.js', oldContent: 'one', newContent: 'two', tabName: 'main.js (proposed)' });
      h.snap('side by side diff');
      await h.env.click('#file-panel-diff .viewer-toolbar-controls .fp-toolbar-btn');
      h.snap('switched to inline');
      await h.env.click('.file-panel-accept-btn');
      h.snap('accepted unchanged');
      await h.env.emit('onMcpOpenDiff', 's1', 'd2', { oldFilePath: '/proj/src/util.js', oldContent: 'a', newContent: 'b' });
      h.lastDiffView().edit('b edited');
      await h.env.click('.file-panel-accept-btn');
      h.snap('accepted edited (inline)');
      await h.env.click('#file-panel-diff .viewer-toolbar-controls .fp-toolbar-btn');
      await h.env.emit('onMcpOpenDiff', 's1', 'd3', { oldFilePath: '/proj/README.md', oldContent: 'r1', newContent: 'r2' });
      h.lastDiffView().edit('r2 edited');
      await h.env.click('.file-panel-accept-btn');
      h.snap('accepted edited (side by side)');
      await h.env.emit('onMcpOpenDiff', 's1', 'd4', { oldFilePath: '/proj/README.md', oldContent: 'r1', newContent: 'r3' });
      await h.env.click('.file-panel-reject-btn');
      h.snap('rejected');
      await h.env.emit('onMcpOpenDiff', 's1', 'd5', { oldFilePath: '', oldContent: '', newContent: 'new file' });
      h.snap('a diff of no file');
      await h.call('handleClose');
      h.snap('closed with the x: rejected');
      await h.env.emit('onMcpOpenDiff', 's1', 'd6', { oldFilePath: '/proj/README.md', oldContent: 'a', newContent: 'b' });
      await h.env.emit('onMcpCloseTab', 's1', 'other');
      h.snap('close of another diff leaves this one');
      await h.env.emit('onMcpCloseTab', 's1', 'd6');
      h.snap('closed by the CLI');
      await h.env.emit('onMcpOpenDiff', 's1', 'd7', { oldFilePath: '/proj/README.md', oldContent: 'a', newContent: 'b' });
      await h.env.emit('onMcpCloseAllDiffs', 's1');
      h.snap('all diffs closed');
      await h.env.emit('onMcpOpenDiff', 's1', 'd8', { oldFilePath: '/proj/README.md', oldContent: 'a', newContent: 'b' });
      await h.env.emit('onMcpDiffResolved', 's1', 'd9', 'accept');
      h.snap('another diff answered on a phone: this one stays');
      await h.env.emit('onMcpDiffResolved', 's1', 'd8', 'accept');
      h.snap('answered on a phone: closed');
      await h.env.emit('onMcpOpenDiff', 's2', 'd10', { oldFilePath: '/proj/README.md', oldContent: 'a', newContent: 'b' });
      h.snap('a diff for a session not shown');
      await h.call('switchPanel', 's2');
      h.snap('that session shown: the diff');
    },
  }),

  'diff-answered-second': () => ({
    results: baseResults({ mcpDiffResponse: async () => false }),
    async run(h) {
      await init(h);
      await h.call('switchPanel', 's1');
      await h.call('openFileInPanel', 's1', '/proj/src/main.js');
      await h.env.emit('onMcpOpenDiff', 's1', 'd1', { oldFilePath: '/proj/src/util.js', oldContent: 'one', newContent: 'two' });
      await h.call('openFileInPanel', 's1', '/proj/README.md');
      h.snap('opening a file with a diff pending');
      await h.env.click('.file-panel-accept-btn');
      h.snap('the phone answered first');
    },
  }),

  'diff-save': () => ({
    results: baseResults(),
    async run(h) {
      await init(h);
      await h.call('switchPanel', 's1');
      await h.env.emit('onMcpOpenDiff', 's1', 'd1', { oldFilePath: '/proj/src/main.js', oldContent: 'one', newContent: 'two' });
      h.lastDiffView().edit('two saved');
      await h.env.click('#file-panel-diff .fp-save-btn');
      h.snap('saved from the side by side diff');
      await h.env.tick(2500);
      h.snap('the button text came back');
      await h.env.click('#file-panel-diff .viewer-toolbar-controls .fp-toolbar-btn');
      h.lastDiffView().edit('two saved inline');
      await h.env.click('#file-panel-diff .fp-save-btn');
      h.snap('saved from the inline diff');
      await h.env.emit('onMcpOpenDiff', 's1', 'd2', { oldFilePath: '', oldContent: '', newContent: 'x' });
      await h.env.click('#file-panel-diff .fp-save-btn');
      h.snap('a diff of no file saves nothing');
      await h.call('handleDiffSave');
      await h.env.click('#file-panel-diff .fp-close-btn');
      h.snap('closed with the toolbar x');
    },
  }),

  'open-errors-and-drafts': () => ({
    results: baseResults({
      getDraft: (filePath: string) => (filePath === '/proj/gone.js' ? { base: 'was here', content: 'typed here' } : null),
      readFileForPanel: async (filePath: string) => {
        if (filePath === '/proj/boom.js') throw new Error('disk on fire');
        if (filePath === '/proj/binary.bin') return { ok: false, code: 'unsupported', error: 'binary' };
        return filePath in FILES ? { ok: true, content: FILES[filePath] } : { ok: false, error: 'This file is gone.' };
      },
    }),
    async run(h) {
      await init(h);
      await h.call('switchPanel', 's1');
      h.record('a file that is gone', await h.call('openFileInPanel', 's1', '/proj/nope.js') === null);
      h.snap('gone');
      h.record('a read that throws', await h.call('openFileInPanel', 's1', '/proj/boom.js') === null);
      h.snap('threw');
      h.record('unsupported', await h.call('openFileInPanel', 's1', '/proj/binary.bin') === null);
      h.snap('unsupported');
      h.record('a gone file with unsaved text', await h.call('openFileInPanel', 's1', '/proj/gone.js') !== null);
      h.snap('the draft is shown');
      h.record('opening in a session not shown', await h.call('openFileInPanel', 's2', '/proj/src/main.js') === null);
      h.snap('not shown');
    },
  }),

  'resize-handle': () => ({
    results: baseResults(),
    localStorage: { filePanelWidth: '500' },
    async run(h) {
      await init(h);
      await h.call('switchPanel', 's1');
      await h.env.emit('onMcpOpenDiff', 's1', 'd1', { oldFilePath: '/proj/src/main.js', oldContent: 'one', newContent: 'two' });
      h.snap('open at the saved width');
      await h.env.dispatch('#file-panel-resize-handle', 'mousedown', { clientX: 800, button: 0 }, 'MouseEvent');
      h.snap('dragging');
      await h.env.dispatch(h.env.document, 'mousemove', { clientX: 700 }, 'MouseEvent');
      h.snap('moved left by 100');
      await h.env.dispatch(h.env.document, 'mousemove', { clientX: 1200 }, 'MouseEvent');
      h.snap('moved right past the minimum');
      await h.env.dispatch(h.env.document, 'mousemove', { clientX: 650 }, 'MouseEvent');
      await h.env.dispatch(h.env.document, 'mouseup', { clientX: 650 }, 'MouseEvent');
      h.snap('released');
      await h.env.dispatch(h.env.document, 'mousemove', { clientX: 100 }, 'MouseEvent');
      h.snap('moving after release changes nothing');
      await h.call('switchPanel', 's2');
      h.snap('another session keeps the default width');
      await h.call('switchPanel', 's1');
      h.snap('this session keeps the dragged width');
    },
  }),

  'project-browser': () => ({
    results: baseResults(),
    async run(h) {
      await init(h);
      h.page(setSession('s1', '/proj'));
      h.page(setSession('s2', ''));
      await h.call('switchPanel', 's1');
      await h.env.click('#project-files-btn');
      h.snap('browser open: loaded');
      await h.env.click('.project-file-tree-row.directory');
      h.snap('src open');
      await h.env.dispatch('.project-file-tree-row[data-path="src/main.js"]', 'contextmenu', { clientX: 5, clientY: 6 }, 'MouseEvent');
      h.snap('context menu on a file');
      await h.env.click('.project-file-tree-row[data-path="src/main.js"]');
      h.snap('main.js opened from the browser');
      await h.env.click('.project-file-tree-row[data-path="README.md"]');
      h.snap('README opened, its row selected');
      await h.env.click('.project-file-tree-row[data-path="logo.png"]');
      h.snap('an unsupported file');
      await h.env.click('.project-file-tree-row.directory');
      h.snap('src closed');
      await h.env.click('#project-file-browser-refresh');
      h.snap('refreshed');
      await h.call('toggleProjectBrowser');
      h.snap('browser closed, files stay');
      await h.call('toggleProjectBrowser');
      h.snap('browser open again');
      await h.call('switchPanel', 's2');
      await h.call('toggleProjectBrowser');
      h.snap('a session without a folder');
      await h.call('toggleProjectBrowser');
      h.snap('closed: nothing left to show');
    },
  }),

  'project-browser-errors': () => ({
    results: baseResults({
      listProjectDirectory: async (root: string, rel: string) => {
        if (rel === '') return { ok: true, entries: [{ name: 'bad', relativePath: 'bad', type: 'directory' }, { name: 'throws', relativePath: 'throws', type: 'directory' }, { name: 'f.js', relativePath: 'f.js', type: 'file', viewable: true }] };
        if (rel === 'throws') throw new Error('listing failed');
        return { ok: false, error: 'Cannot list this folder.' };
      },
      readProjectFile: async () => ({ ok: false, error: 'Cannot preview it.' }),
    }),
    async run(h) {
      await init(h);
      h.page(setSession('s1', '/proj'));
      await h.call('switchPanel', 's1');
      await h.env.click('#project-files-btn');
      await h.env.click('.project-file-tree-row[data-path="bad"]');
      h.snap('a folder that cannot be listed');
      await h.env.click('.project-file-tree-row[data-path="throws"]');
      h.snap('a listing that throws');
      await h.env.click('.project-file-tree-row[data-path="f.js"]');
      h.snap('a file that cannot be previewed');
      await h.env.emit('onMcpOpenDiff', 's1', 'd1', { oldFilePath: '/proj/f.js', oldContent: 'a', newContent: 'b' });
      await h.env.click('.project-file-tree-row[data-path="f.js"]');
      h.snap('a file chosen with a diff pending');
    },
  }),

  'empty-folder-and-reveal': () => ({
    results: baseResults({ listProjectDirectory: async () => ({ ok: true, entries: [] }) }),
    async run(h) {
      await init(h);
      h.page(setSession('s1', '/proj'));
      await h.call('switchPanel', 's1');
      await h.env.click('#project-files-btn');
      h.snap('empty folder');
    },
  }),

  'file-actions-and-restore': () => ({
    results: baseResults({ readFileForPanel: async (filePath: string) => ({ ok: true, content: `read ${filePath}` }) }),
    localStorage: {
      'filePanelTabs:s1': JSON.stringify([{ path: '/proj/src/main.js', used: 1 }, { path: '/proj/src/util.js', used: 2 }]),
    },
    async run(h) {
      await init(h);
      h.page(setSession('s1', '/proj'));
      await h.call('switchPanel', 's1');
      h.snap('the files of the last run are back');
      await h.env.settle();
      h.snap('settled');
      await h.call('applyBrowserFileAction', { ...entry('src/main.js'), action: 'rename', newRelativePath: 'src/app.js', newFilePath: '/proj/src/app.js' });
      h.snap('renamed');
      await h.call('applyBrowserFileAction', { ...entry('src/util.js'), action: 'trash' });
      await h.env.settle();
      h.snap('trashed');
      h.record('a folder with no diff', await h.call('canManageBrowserEntry', '/proj', 'src'));
      await h.env.emit('onMcpOpenDiff', 's1', 'd1', { oldFilePath: '/proj/src/app.js', oldContent: 'a', newContent: 'b' });
      h.record('the diff file', await h.call('canManageBrowserEntry', '/proj', 'src/app.js'));
      h.record('another file', await h.call('canManageBrowserEntry', '/proj', 'README.md'));
      h.record('its folder', await h.call('canManageBrowserEntry', '/proj', 'src'));
      await h.call('applyBrowserFileAction', { ...entry('src/app.js'), action: 'rename', newRelativePath: 'src/main2.js', newFilePath: '/proj/src/main2.js' });
      h.snap('the diff file renamed');
      await h.call('applyBrowserFileAction', { ...entry('src/main2.js'), action: 'trash' });
      await h.env.settle();
      h.snap('the diff file trashed: the diff goes');
      h.record('tab key', h.page("fileTabsKey('s1')"));
      await h.call('rekeyFilePanelState', 's1', 's9');
      h.snap('session renamed');
      h.record('keys after rekey', h.page('[...filePanelState.keys()]'));
    },
  }),

  'session-renamed-while-shown': () => ({
    results: baseResults(),
    async run(h) {
      await init(h);
      h.page(setSession('s9', '/proj'));
      await h.call('switchPanel', 's9');
      await h.call('openFileInPanel', 's9', '/proj/src/main.js');
      await h.call('toggleProjectBrowser');
      await h.call('switchPanel', 's1');
      await h.call('openFileInPanel', 's1', '/proj/README.md');
      h.snap('two sessions');
      await h.call('rekeyFilePanelState', 's1', 's9');
      h.snap('the first one takes the other\'s id');
      h.record('keys after rekey', h.page('[...filePanelState.keys()]'));
      await h.call('rekeyFilePanelState', 'unknown', 'whatever');
      h.snap('an unknown id changes nothing');
    },
  }),
};
