// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The driver of the project Files tab's goldens (files-tab.golden.test.tsx):
// opens index.html with the classic scripts the tab needs (the legacy
// project-files-view.js, or none when the TypeScript module is installed over
// the page), the stand-ins of what projects-view.js, the app shell and the viewers
// give it, a made-up project with a fake file system behind window.api, then
// runs one scenario of interactions and takes a snapshot after each step:
// the tab's normalized HTML, the menu or dialog on top, the window.api calls,
// the page stand-ins' calls, alerts and the stored keys.
/// <reference types="node" />
import * as React from 'react';
import { createRequire } from 'node:module';
import { escapeHtml, shellEscape } from '../../ui/utils';

const require = createRequire(import.meta.url);
const { normalizeHtml } = require('../../../../testing/golden/index.js') as { normalizeHtml(node: Node, opts?: object): string };
const { viewerScriptViaNode } = require('../../../../testing/viewer-classic.js') as { viewerScriptViaNode(opts: object): string };
const vm = require('node:vm') as typeof import('node:vm');
// project-window.js is TypeScript now (R20b, views/project-page/project-window.ts): once the file is gone, its part of the
// islands bundle gives the page PROJECT_WINDOW (from the page's address) before the other scripts.
const { r20bInstallProjectWindow, r20bScripts } = require('../../../../testing/r20b-islands-classic.js') as {
  r20bInstallProjectWindow(win: { eval(code: string): unknown }): void;
  r20bScripts(names: string[]): string[];
};

type Fn = (...args: unknown[]) => unknown;
type Win = Window & Record<string, unknown>;

/** The env of loadLegacy / renderReact, as far as the driver uses it. */
export interface View {
  window: Win;
  document: Document;
  dom: { getInternalVMContext(): object };
  localStorage: { dump(): Record<string, string> };
  dialogs: { type: string; message: string }[];
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void; emit(method: string, ...args: unknown[]): number };
  html(selector?: string): string;
  click(selector: string | Element): Promise<unknown>;
  input(selector: string | Element, value: string): Promise<unknown>;
  keydown(selector: string | Element, key: string, init?: Record<string, unknown>): Promise<unknown>;
  dispatch(selector: string | Element, type: string, init?: Record<string, unknown>, ctor?: string): Promise<unknown>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  tick(ms: number): Promise<void>;
  run(fn: (win: Win) => unknown): Promise<unknown>;
  settle(): Promise<void>;
  unmount?(): Promise<void>;
  close(): void;
}

export interface Golden {
  loadLegacy(opts: object): Promise<View>;
  renderReact(element: unknown, opts: object): Promise<View>;
}

export const NOW = Date.UTC(2026, 0, 1, 15, 30);
export const ROOT = '/work/demo';
export const APP = '/code/app';
export const FEATURE = '/code/app.worktrees/feature';

export interface Session { sessionId: string; runtime: string; title: string; projectPath: string; modified: string; type?: string }
export interface Project {
  id: string; name: string; root: string; folders: { path: string; mode: string; realPath?: string }[]; sessions: Session[];
}

export const SESSIONS: Session[] = [
  { sessionId: 's1', runtime: 'claude', title: 'Fix <the> cart', projectPath: ROOT, modified: '2026-01-01T15:00:00.000Z' },
  { sessionId: 's2', runtime: 'codex', title: 'Second chat', projectPath: ROOT, modified: '2026-01-01T14:00:00.000Z' },
  { sessionId: 's3', runtime: 'claude', title: 'A shell', projectPath: ROOT, modified: '2026-01-01T13:00:00.000Z', type: 'terminal' },
];

export function makeProject(withFolders = true, sessions: Session[] = []): Project {
  return {
    id: 'p1', name: 'Demo', root: ROOT,
    folders: withFolders ? [{ path: APP, mode: 'in-place' }, { path: FEATURE, mode: 'worktree', realPath: '/real/feature' }] : [],
    sessions,
  };
}

// --- The fake file system behind window.api ---

interface Entry { name: string; relativePath: string; type: string; viewable?: boolean }
const file = (rel: string, viewable = true): Entry => ({ name: rel.split('/').pop() as string, relativePath: rel, type: 'file', viewable });
const dir = (rel: string): Entry => ({ name: rel.split('/').pop() as string, relativePath: rel, type: 'directory' });

export function makeFs(): { trees: Record<string, Record<string, Entry[]>>; contents: Record<string, string> } {
  return {
    trees: {
      [ROOT]: {
        '': [dir('.git'), dir('docs'), dir('src'), file('CLAUDE.md'), file('README.md'), file('logo.png', false), { name: 'sock', relativePath: 'sock', type: 'other' }, file('.DS_Store')],
        docs: [file('docs/a b.md'), file('docs/notes.md')],
        src: [dir('src/util'), file('src/index.ts')],
        'src/util': [file('src/util/helpers.ts')],
      },
      [APP]: { '': [dir('lib'), file('app.js')], lib: [file('lib/main.js')] },
      [FEATURE]: { '': [] },
    },
    contents: {
      [`${ROOT}/CLAUDE.md`]: '# Brief\n',
      [`${ROOT}/README.md`]: '# Demo <shop>\n',
      [`${ROOT}/docs/notes.md`]: 'Some notes\n',
      [`${ROOT}/docs/a b.md`]: 'Spaced\n',
      [`${ROOT}/src/index.ts`]: 'export const a = 1;\n',
      [`${ROOT}/src/util/helpers.ts`]: 'export const h = 2;\n',
      [`${APP}/app.js`]: 'app();\n',
      [`${APP}/lib/main.js`]: 'main();\n',
    },
  };
}

type FsModel = ReturnType<typeof makeFs>;

const parentOf = (rel: string) => { const i = rel.lastIndexOf('/'); return i < 0 ? '' : rel.slice(0, i); };
const baseOf = (rel: string) => rel.slice(rel.lastIndexOf('/') + 1);
const join = (a: string, b: string) => (a ? `${a}/${b}` : b);

/** The window.api answers of the project's files, over a mutable file system. */
export function apiResults(model: FsModel, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const { trees, contents } = model;
  const list = (root: string, rel: string) => trees[root]?.[rel];
  const has = (root: string, rel: string) => list(root, parentOf(rel))?.some(e => e.relativePath === rel);
  const add = (root: string, rel: string, kind: string) => {
    const parent = parentOf(rel);
    const tree = (trees[root] ||= { '': [] });
    // Folders on the way.
    const parts = parent ? parent.split('/') : [];
    for (let i = 0; i < parts.length; i++) {
      const up = parts.slice(0, i + 1).join('/');
      const into = tree[parts.slice(0, i).join('/')] ||= [];
      if (!into.some(e => e.relativePath === up)) into.push(dir(up));
      tree[up] ||= [];
    }
    (tree[parent] ||= []).push(kind === 'folder' ? dir(rel) : file(rel));
    if (kind === 'folder') tree[rel] ||= [];
    else contents[`${root}/${rel}`] ||= '';
  };
  const remove = (root: string, rel: string) => {
    const tree = trees[root];
    if (!tree) return;
    tree[parentOf(rel)] = (tree[parentOf(rel)] || []).filter(e => e.relativePath !== rel);
    delete tree[rel];
  };
  return {
    listProjectDirectory: (root: string, rel: string) => {
      const entries = list(root, rel);
      return Promise.resolve(entries ? { ok: true, entries: entries.map(e => ({ ...e })) } : { ok: false, error: `Cannot read ${rel || root}` });
    },
    readProjectFile: (root: string, rel: string) => {
      if (rel === 'logo.png') return Promise.resolve({ ok: false, code: 'PREVIEW_UNAVAILABLE', error: 'No preview' });
      const content = contents[`${root}/${rel}`];
      return Promise.resolve(content === undefined ? { ok: false, error: `Cannot read ${rel}` } : { ok: true, content, filePath: `${root}/${rel}` });
    },
    createProjectFile: (_id: string, rel: string) => { contents[`${ROOT}/${rel}`] = `# ${rel}\n`; add(ROOT, rel, 'file'); return Promise.resolve({ ok: true }); },
    createProjectEntry: (root: string, folderRel: string, name: string, kind: string) => {
      const rel = join(folderRel, name);
      if (has(root, rel)) return Promise.resolve({ ok: false, error: `${name} already exists` });
      add(root, rel, kind);
      return Promise.resolve({ ok: true, action: 'create', projectPath: root, relativePath: rel, filePath: `${root}/${rel}`, kind });
    },
    manageProjectEntry: (root: string, rel: string, action: string, name?: string) => {
      if (action === 'reveal' || action === 'open-folder') return Promise.resolve({ ok: true });
      if (action === 'rename') {
        const next = join(parentOf(rel), name as string);
        if (has(root, next)) return Promise.resolve({ ok: false, error: `${name} already exists` });
        const was = list(root, parentOf(rel))?.find(e => e.relativePath === rel);
        remove(root, rel);
        add(root, next, was?.type === 'directory' ? 'folder' : 'file');
        contents[`${root}/${next}`] = contents[`${root}/${rel}`] ?? '';
        return Promise.resolve({ ok: true, action: 'rename', projectPath: root, relativePath: rel, newRelativePath: next, filePath: `${root}/${rel}`, newFilePath: `${root}/${next}` });
      }
      if (action === 'trash') {
        if (rel === 'sock') return Promise.resolve({ ok: false, error: 'Cannot move sock to the Trash' });
        remove(root, rel);
        return Promise.resolve({ ok: true, action: 'trash', projectPath: root, relativePath: rel, filePath: `${root}/${rel}` });
      }
      return Promise.resolve({ ok: false, error: 'Unknown action' });
    },
    trashProjectEntries: (root: string, rels: string[]) => {
      const failed = rels.filter(rel => rel === 'sock').map(rel => ({ rel, error: 'In use' }));
      const removed = rels.filter(rel => rel !== 'sock');
      for (const rel of removed) remove(root, rel);
      return Promise.resolve({
        ok: true, action: 'trash-many', projectPath: root, removed, failed,
        changes: removed.map(rel => ({ action: 'trash', projectPath: root, relativePath: rel, filePath: `${root}/${rel}` })),
      });
    },
    pasteProjectEntry: (fromRoot: string, fromRel: string, toRoot: string, folderRel: string, mode: string) => {
      const next = join(folderRel, baseOf(fromRel));
      if (has(toRoot, next)) return Promise.resolve({ ok: false, error: `${baseOf(fromRel)} already exists there` });
      const was = list(fromRoot, parentOf(fromRel))?.find(e => e.relativePath === fromRel);
      if (mode === 'move') remove(fromRoot, fromRel);
      add(toRoot, next, was?.type === 'directory' ? 'folder' : 'file');
      return Promise.resolve({
        ok: true, action: mode, projectPath: fromRoot, relativePath: fromRel, newProjectPath: toRoot, newRelativePath: next,
        filePath: `${fromRoot}/${fromRel}`, newFilePath: `${toRoot}/${next}`,
      });
    },
    duplicateProjectEntry: (root: string, rel: string) => {
      const dot = rel.lastIndexOf('.');
      const next = dot > 0 ? `${rel.slice(0, dot)} copy${rel.slice(dot)}` : `${rel} copy`;
      add(root, next, 'file');
      return Promise.resolve({ ok: true, action: 'duplicate', projectPath: root, relativePath: rel, newRelativePath: next, filePath: `${root}/${rel}`, newFilePath: `${root}/${next}` });
    },
    getDraft: () => null,
    saveProjectBrief: () => Promise.resolve({ ok: true }),
    saveFileForPanel: () => Promise.resolve({ ok: true }),
    openPath: () => Promise.resolve({}),
    openFileExternally: () => Promise.resolve({ ok: true }),
    openFileWithApp: (filePath: string, _root: string, appPath: string | null) => Promise.resolve({ ok: true, appPath: appPath || '/Applications/Other.app', appName: 'Other', filePath }),
    getFileTimeline: (_root: string, rel: string) => Promise.resolve({
      ok: true, repoRoot: rel === 'docs' ? '/code/app' : ROOT, uncommitted: rel === 'docs/notes.md',
      entries: [
        { hash: 'a'.repeat(40), shortHash: 'aaaaaaa', subject: 'Reword <notes>', authorName: 'Ada', authorEmail: 'ada@example.com', date: NOW - 2 * 3600_000, path: rel },
        { hash: 'b'.repeat(40), shortHash: 'bbbbbbb', subject: 'Add notes', authorName: 'Grace', authorEmail: 'grace@example.com', date: NOW - 40 * 86400_000, path: rel, oldPath: 'old.md' },
      ],
    }),
    getFileTimelineDiff: () => Promise.resolve({ ok: true, oldContent: 'one\n', newContent: 'one\ntwo\n' }),
    getFileAtCommit: () => Promise.resolve({ ok: true, content: 'at version\n' }),
    ...extra,
  };
}

// --- The page around the tab ---

export interface PageOpts {
  platform?: string;
  project?: Project;
  sessions?: boolean;
  windowQuery?: string;
  fsModel?: FsModel;
  results?: Record<string, unknown>;
}

export interface PageLog { page: unknown[]; }

class FakeViewerPanel {
  filePath: string | null = null;
  host: HTMLElement;
  log: unknown[];
  constructor(host: HTMLElement, options: Record<string, unknown>, log: unknown[]) {
    this.host = host;
    this.log = log;
    this.log.push(['panel:new', Object.keys(options).sort()]);
  }
  open(title: string, filePath: string, content: string, options?: unknown) {
    this.filePath = filePath;
    this.log.push(['panel:open', title, filePath, content, options ?? null]);
    this.host.textContent = `side ${filePath}`;
  }
  async confirmLeave() { this.log.push(['panel:confirmLeave', this.filePath]); return true; }
  destroy(options?: unknown) { this.log.push(['panel:destroy', this.filePath, options ?? null]); this.filePath = null; }
  async relocate(title: string, path: string) { this.log.push(['panel:relocate', title, path]); this.filePath = path; }
  goToLocation(line: number, column?: number) { this.log.push(['panel:goTo', line, column ?? null]); }
}

interface FakeTab { path: string; data: Record<string, unknown>; loaded: boolean; panel: FakeViewerPanel }

/** The part of EditorTabs the Files tab uses: tabs, find/add/fill/activate/remove/relocate/mirror, recording into `log`. */
export function fakeClasses(log: unknown[]) {
  class FakePanel extends FakeViewerPanel { constructor(host: HTMLElement, options: Record<string, unknown>) { super(host, options, log); } }
  class FakeEditorTabs {
    tabs: FakeTab[] = [];
    active: FakeTab | null = null;
    bar = {};
    host: HTMLElement;
    options: Record<string, unknown>;
    constructor(host: HTMLElement, options: Record<string, unknown>) {
      this.host = host;
      this.options = options;
      log.push(['tabs:new', options.storageKey, Object.keys(options).sort()]);
    }
    find(path: string) { return this.tabs.find(t => t.path === path) || null; }
    add(path: string, data: Record<string, unknown>) {
      const tab: FakeTab = { path, data: { ...data }, loaded: false, panel: new FakePanel(document.createElement('div'), {}) };
      this.tabs.push(tab);
      log.push(['tabs:add', path, data]);
      return tab;
    }
    fill(tab: FakeTab, content: unknown, result: unknown) {
      tab.loaded = true;
      log.push(['tabs:fill', tab.path, content, result && typeof result === 'object' ? (result as Record<string, unknown>).missing ?? null : null]);
    }
    activate(tab: FakeTab) {
      this.active = tab;
      this.host.textContent = `editing ${tab.path}`;
      log.push(['tabs:activate', tab.path]);
      (this.options.onActivate as ((t: FakeTab) => void) | undefined)?.(tab);
    }
    remove(tab: FakeTab, options?: unknown) {
      this.tabs = this.tabs.filter(t => t !== tab);
      if (this.active === tab) this.active = null;
      log.push(['tabs:remove', tab.path, options ?? null]);
      (this.options.onRemove as ((t: FakeTab) => void) | undefined)?.(tab);
    }
    async relocate(tab: FakeTab, next: string, data: Record<string, unknown>) {
      log.push(['tabs:relocate', tab.path, next, data]);
      tab.path = next;
      Object.assign(tab.data, data);
    }
    mirror(files: unknown) { log.push(['tabs:mirror', files]); }
    lastUsed() { return this.tabs.at(-1) || null; }
  }
  return { FakePanel, FakeEditorTabs };
}

const proxyIcons = (prefix: string) => new Proxy({}, { get: (_t, name) => (size?: number) => `<i class="${prefix}-${String(name)}-${size ?? ''}"></i>` });

/** The names the Files tab reads from the page, as a map to define on the window. */
export function pageGlobals(opts: PageOpts, log: unknown[]): Record<string, unknown> {
  const project = opts.project ?? makeProject();
  const { FakePanel, FakeEditorTabs } = fakeClasses(log);
  // A DOM node is logged as {} (what its own enumerable properties were when the page's HTML was strings): React keeps its bookkeeping on the nodes it owns, which is no part of what was asked of the stand-in.
  const logged = (a: unknown) => (typeof a === 'function' ? '[fn]' : a && typeof a === 'object' && 'nodeType' in a ? {} : a);
  const rec = (name: string, result?: unknown) => (...args: unknown[]) => { log.push([name, ...args.map(logged)]); return typeof result === 'function' ? (result as Fn)(...args) : result; };
  const gitState: Record<string, unknown> = { selectedRepos: [], rows: [], repositories: null };
  return {
    projectsUi: { files: new Map() },
    cachedProjectTreeAll: { projects: [project] },
    selectedProject: () => project,
    findTreeProject: (id: string) => (id === project.id ? project : null),
    pathBasename: (p: string) => { const parts = String(p || '').split(/[\\/]/).filter(Boolean); return parts[parts.length - 1] || p; },
    folderChipLabel: (_p: Project, f: { path: string }) => `chip ${f.path.split('/').pop()}`,
    fileKey: (p: Project, name: string) => `${p.id}:${name}`,
    renderPlanMeta: rec('renderPlanMeta'),
    renderOverview: rec('renderOverview'),
    showProjectTab: rec('showProjectTab'),
    selectProject: rec('selectProject'),
    setProjectGitView: rec('setProjectGitView'),
    activeTab: 'sessions',
    launchTargetFor: (p: Project) => ({ projectPath: p.root, projectId: p.id, kind: 'project' }),
    projectSessionsAll: (p: Project) => p.sessions,
    sessionTitle: (s: Session) => s.title,
    cliIcon: (s: Session, size = 14) => `<i class="cli-${s.runtime}-${size}"></i>`,
    activePtyIds: new Set(opts.sessions ? ['s1', 's2', 's3'] : []),
    sessionEventTime: (s: Session) => Date.parse(s.modified),
    openSession: rec('openSession'),
    launchTerminalSession: rec('launchTerminalSession'),
    resolveDefaultSessionOptions: (target: unknown) => { log.push(['resolveDefaultSessionOptions', target]); return Promise.resolve({ model: 'default' }); },
    launchNewSession: (target: unknown, options: unknown) => { log.push(['launchNewSession', target, options]); return Promise.resolve('new-1'); },
    openFileInWindow: rec('openFileInWindow'),
    flushViewerDrafts: rec('flushViewerDrafts'),
    knIsAttached: (_p: Project, root: string) => root === APP,
    knOpenFileSymbols: rec('knOpenFileSymbols'),
    gitGraphState: (id: string) => { log.push(['gitGraphState', id]); return gitState; },
    gitGraphSaveUiPrefs: rec('gitGraphSaveUiPrefs'),
    gitGraphFocusPending: rec('gitGraphFocusPending'),
    renderProjectGitGraphTab: () => undefined,
    openFilesSearch: rec('openFilesSearch'),
    focusFilesSearch: rec('focusFilesSearch'),
    filesSearchHeadHandlers: (_p: Project, _root: string, _body: Element) => ({
      'search-refresh': rec('search-refresh'), 'search-clear': rec('search-clear'), 'search-collapse': rec('search-collapse'),
    }),
    renderFilesSearch: (_p: Project, root: string, el: HTMLElement) => { log.push(['renderFilesSearch', root]); el.textContent = `search in ${root}`; },
    applyFilesViewFileAction: rec('applyFilesViewFileAction'),
    applyBrowserFileAction: rec('applyBrowserFileAction'),
    canManageBrowserEntry: (root: string, rel: string) => !(root === ROOT && rel === 'docs/busy.md'),
    createUnifiedMergeViewer: (host: HTMLElement, before: string, after: string, path: string, options: unknown) => {
      log.push(['createUnifiedMergeViewer', path, before, after, options]);
      host.innerHTML = `<div class="viewer-stub" data-kind="diff" data-path="${path}"></div>`;
      return { destroy: () => log.push(['viewer:destroy', path]) };
    },
    createReadOnlyViewer: (host: HTMLElement, content: string, path: string) => {
      log.push(['createReadOnlyViewer', path, content]);
      host.innerHTML = `<div class="viewer-stub" data-kind="file" data-path="${path}"></div>`;
      return { destroy: () => log.push(['viewer:destroy', path]) };
    },
    escapeHtml,
    shellEscape,
    LAUNCH_CLIS: ['claude', 'codex', 'opencode'],
    harnessLabel: (id: string) => ({ claude: 'Claude', codex: 'Codex', opencode: 'OpenCode' } as Record<string, string>)[id] || String(id),
    harnessIcon: (id: string, size = 14, cls = '') => `<i class="harness-${id}-${size}${cls ? ` ${cls}` : ''}"></i>`,
    cliIconClass: (id: string) => (id && id !== 'claude' ? `${id}-icon` : ''),
    PICONS: proxyIcons('picon'),
    ICONS: proxyIcons('icon'),
    fileIconHtml: (name: string, o?: { dir?: boolean; open?: boolean }) => `<i class="fi" data-name="${name}"${o?.dir ? ' data-dir' : ''}${o?.open ? ' data-open' : ''}></i>`,
    ViewerPanel: FakePanel,
    EditorTabs: FakeEditorTabs,
  };
}

/** The names the TypeScript module also reads as bare globals of the test's realm (the page's own are lexical or window properties). */
export const BARE_NAMES = [
  'projectsUi', 'cachedProjectTreeAll', 'selectedProject', 'findTreeProject', 'folderChipLabel', 'fileKey', 'renderPlanMeta', 'renderOverview', 'showProjectTab', 'selectProject',
  'setProjectGitView', 'activeTab', 'launchTargetFor', 'projectSessionsAll', 'sessionTitle', 'cliIcon', 'activePtyIds', 'sessionEventTime', 'openSession', 'launchTerminalSession',
  'resolveDefaultSessionOptions', 'launchNewSession', 'openFileInWindow', 'flushViewerDrafts', 'knIsAttached', 'knOpenFileSymbols', 'gitGraphState', 'gitGraphSaveUiPrefs',
  'gitGraphFocusPending', 'renderProjectGitGraphTab', 'openFilesSearch', 'focusFilesSearch', 'filesSearchHeadHandlers', 'renderFilesSearch', 'applyFilesViewFileAction',
  'applyBrowserFileAction', 'canManageBrowserEntry', 'createUnifiedMergeViewer', 'createReadOnlyViewer', 'PICONS', 'ICONS', 'fileIconHtml', 'ViewerPanel', 'EditorTabs',
  'projectViewer', 'LAUNCH_CLIS', 'harnessLabel', 'harnessIcon', 'cliIconClass', 'PROJECT_WINDOW', 'SESSION_WINDOW', 'escapeHtml', 'shellEscape', 'pathBasename', 'CSS',
  'FileSelection', 'showContextMenu', 'showPromptDialog', 'projectEntryPath', 'remapFileActionPath', 'remapFileActionRelative', 'openUnsupportedFile',
];

/** The classic scripts of index.html the tab runs with, and the viewer helpers of file-actions.ts for the legacy file (the module imports them). */
export const SCRIPTS = r20bScripts(['project-window.js', 'file-selection.js']);

/**
 * index.html with the page stand-ins, the viewer helpers and, for the legacy
 * tab, project-files-view.js; `projectViewer` holds an empty #ws-body.
 */
export async function openPage(golden: Golden, opts: PageOpts & { legacy: boolean; install?: () => Promise<void> }): Promise<{ view: View; log: unknown[]; project: Project; fsModel: FsModel }> {
  const log: unknown[] = [];
  const project = opts.project ?? makeProject(true, opts.sessions ? SESSIONS : []);
  const fsModel = opts.fsModel ?? makeFs();
  const platform = opts.platform ?? 'linux';
  const view = await golden.loadLegacy({
    page: 'index',
    url: `http://localhost/index.html${opts.windowQuery ?? ''}`,
    results: apiResults(fsModel, opts.results),
    time: NOW,
    scripts: [...SCRIPTS, ...(opts.legacy ? ['project-files-view.js'] : [])],
    globals: {
      ...pageGlobals({ ...opts, project }, log),
      CSS: { escape: (s: string) => String(s).replace(/["\\]/g, '\\$&') },
    },
    onScriptError: 'collect',
    beforeScripts: (env: View) => {
      const context = env.dom.getInternalVMContext();
      r20bInstallProjectWindow(env.window as unknown as { eval(code: string): unknown });
      // The viewer helpers (projectEntryPath, remapFileAction*, openUnsupportedFile) as the page's globals, for the legacy file.
      if (opts.legacy) {
        vm.runInContext(viewerScriptViaNode({ names: ['projectEntryPath', 'remapFileActionPath', 'remapFileActionRelative', 'openUnsupportedFile', 'editorRelativePath', 'editorProjectRoot', 'editorProjectName'] }), context);
      }
    },
  });
  const api = view.window.api as unknown as Record<string, unknown>;
  Object.defineProperty(view.window, 'api', { configurable: true, writable: true, value: new Proxy(api, { get: (t, p) => (p === 'platform' ? platform : Reflect.get(t, p)) }) });
  // jsdom lacks scrollIntoView and layout.
  ((view.window as unknown as typeof globalThis).Element.prototype as unknown as Record<string, unknown>).scrollIntoView = function scrollIntoView(this: Element, o: unknown) { log.push(['scrollIntoView', this.getAttribute('data-rel'), o]); };
  const viewer = view.document.getElementById('project-viewer') || view.document.body.appendChild(Object.assign(view.document.createElement('div'), { id: 'project-viewer' }));
  viewer.innerHTML = '<div id="ws-body"></div>';
  Object.defineProperty(view.window, 'projectViewer', { configurable: true, writable: true, value: viewer });
  let page: View = view;
  if (!opts.legacy) {
    // The TypeScript module over the page: renderReact installs the page's globals (window, document, the fake clock) for it,
    // the page's lexical names are read at call time as bare names, and the island publishes the old names.
    page = await golden.renderReact(React.createElement(React.Fragment), { env: view, lexical: BARE_NAMES });
    await opts.install?.();
    // R23e: the tab imports what it called by bare name; the world's stand-ins are what it calls.
    (await import('./files-tab-world')).pointFilesEnvAt(name => (globalThis as unknown as Record<string, unknown>)[name]);
  }
  page.fake.take();
  return { view: page, log, project, fsModel };
}

// --- Snapshots ---

export interface Snapshot { step: string; html: string; overlayHtml: string; calls: { method: string; args: unknown[] }[]; page: unknown[]; alerts: string[]; storage: Record<string, string> }

const OVERLAYS = ['.ctx-menu', '.add-project-overlay'];

export class Recorder {
  snaps: Snapshot[] = [];
  view: View;
  log: unknown[];
  private dialogsSeen = 0;
  constructor(view: View, log: unknown[]) {
    this.view = view;
    this.log = log;
  }

  snap(step: string): Snapshot {
    const { view } = this;
    const overlays: string[] = [];
    for (const selector of OVERLAYS) view.document.querySelectorAll(selector).forEach(el => overlays.push(normalizeHtml(el)));
    const alerts = view.dialogs.slice(this.dialogsSeen).map(d => `${d.type}: ${d.message}`);
    this.dialogsSeen = view.dialogs.length;
    const storage: Record<string, string> = {};
    for (const [key, value] of Object.entries(view.localStorage.dump())) if (/^(project-files|editorTabs|projectWindowFiles|files\.)/.test(key)) storage[key] = value;
    const snap: Snapshot = {
      step, html: view.html('#project-viewer'), overlayHtml: overlays.join('\n'),
      calls: view.fake.take(), page: this.log.splice(0), alerts, storage,
    };
    this.snaps.push(snap);
    return snap;
  }
}

export interface Driver {
  view: View;
  project: Project;
  rec: Recorder;
  snap(step: string): void;
  /** Draws the tab for the project (renderFilesTab) into #ws-body. */
  draw(): Promise<void>;
  click(selector: string | Element): Promise<unknown>;
  key(selector: string | Element, key: string, init?: Record<string, unknown>): Promise<unknown>;
  rightClick(selector: string | Element): Promise<unknown>;
  type(selector: string, value: string): Promise<unknown>;
  /** Click the item of the open menu with this label. */
  menuItem(label: string): Promise<unknown>;
  /** The labels of the open menu's items, as a snapshot would see them. */
  closeMenu(): Promise<unknown>;
  row(rel: string): string;
  /** Press the open prompt's primary button (or Cancel). */
  confirmDialog(): Promise<unknown>;
  cancelDialog(): Promise<unknown>;
  call(name: string, ...args: unknown[]): Promise<unknown>;
  tick(ms: number): Promise<void>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  setResult(method: string, result: unknown): void;
}

export function makeDriver(view: View, log: unknown[], project: Project): Driver {
  const rec = new Recorder(view, log);
  const d: Driver = {
    view, project, rec,
    snap: step => { rec.snap(step); },
    draw: async () => {
      await view.run((win) => {
        const body = win.document.getElementById('ws-body') as HTMLElement;
        (win.renderFilesTab as Fn)(project, body);
      });
      for (let i = 0; i < 4; i++) await view.settle();
    },
    click: sel => view.click(sel),
    key: (sel, key, init) => view.keydown(sel, key, init),
    rightClick: sel => view.dispatch(sel, 'contextmenu', { clientX: 30, clientY: 40 }, 'MouseEvent'),
    type: (sel, value) => view.input(sel, value),
    menuItem: async (label) => {
      const items = [...view.document.querySelectorAll('.ctx-menu .ctx-item')] as HTMLElement[];
      const item = items.find(el => el.querySelector('.ctx-label')?.textContent === label);
      if (!item) throw new Error(`no menu item ${label}: ${items.map(i => i.textContent).join(' | ')}`);
      return view.click(item);
    },
    closeMenu: () => view.keydown(view.document.body, 'Escape'),
    row: rel => `#ws-files-list .ws-file-row[data-rel="${rel}"]`,
    confirmDialog: () => view.click('.add-project-overlay .add-project-add-btn'),
    cancelDialog: () => view.click('.add-project-overlay .add-project-cancel-btn'),
    call: (name, ...args) => view.run(win => (win[name] as Fn)(...args)),
    tick: ms => view.tick(ms),
    emit: (method, ...args) => view.emit(method, ...args),
    setResult: (method, result) => view.fake.setResult(method, result),
  };
  return d;
}

type Step = (d: Driver) => Promise<void>;
/** The page's clock (the fake one), not the test's. */
const pageNow = (win: Win): number => (win as unknown as { Date: DateConstructor }).Date.now();
const sleepTick = async (d: Driver) => { for (let i = 0; i < 3; i++) await d.view.settle(); };

const mac = { platform: 'darwin' };

/** A scenario: the page it opens and the interactions it runs. */
export interface Scenario { page?: PageOpts; draw?: boolean; run: Step }

const NEW_CHAT_MENU = 'Add File to New Chat';

export const SCENARIOS: Record<string, Scenario> = {
  // The tab for a project with attached folders, then without.
  'tab-with-folders': {
    run: async (d) => {
      await d.draw();
      d.snap('drawn');
      await d.click('.ws-files-root[data-root="/code/app"]');
      d.snap('attached folder tab');
      await d.click('.ws-files-root[data-root="/code/app.worktrees/feature"]');
      d.snap('empty worktree tab');
      await d.click('.ws-files-root[data-root="/work/demo"]');
      d.snap('project tab again');
      await d.click('.ws-files-root[data-root="/work/demo"]');
      d.snap('same tab clicked again');
    },
  },
  'tab-without-folders': {
    page: { project: makeProject(false) },
    run: async (d) => { await d.draw(); d.snap('drawn'); },
  },
  'tab-folder-detached': {
    run: async (d) => {
      await d.draw();
      await d.click('.ws-files-root[data-root="/code/app"]');
      d.project.folders = [];
      await d.draw();
      d.snap('its folder was detached: back on the project folder');
    },
  },
  'tab-errors': {
    page: { results: { listProjectDirectory: (root: string, rel: string) => Promise.resolve(rel === '' && root === ROOT ? { ok: false, error: 'Cannot <read> the folder' } : { ok: false }) } },
    run: async (d) => {
      await d.draw();
      d.snap('root error');
      await d.click('.ws-files-root[data-root="/code/app"]');
      d.snap('no reason given');
    },
  },
  // Expand, collapse, icons, opening files and the viewer.
  tree: {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      d.snap('docs expanded');
      await d.click(d.row('src'));
      await d.click(d.row('src/util'));
      d.snap('nested folders expanded');
      await d.click(d.row('src/util'));
      d.snap('src/util collapsed');
      await d.click(d.row('docs/notes.md'));
      d.snap('file opened in the editor');
      await d.click(d.row('docs/notes.md'));
      d.snap('same file clicked again');
      await d.click(d.row('README.md'));
      d.snap('another file');
      await d.click(d.row('logo.png'));
      d.snap('a file with no preview opens in its application');
      await d.click(d.row('sock'));
      d.snap('an entry that is not a file does nothing');
      await d.click(d.row('docs'));
      d.snap('docs collapsed');
      await d.call('markSelectedRow', 'CLAUDE.md');
      d.snap('row marked from outside');
    },
  },
  'open-errors': {
    run: async (d) => {
      await d.draw();
      await d.call('openFileInProjectEditor', d.project, 'missing.md', { root: ROOT });
      d.snap('missing file with no tab open');
      await d.click(d.row('README.md'));
      await d.call('openFileInProjectEditor', d.project, 'missing.md', { root: ROOT });
      d.snap('missing file with a tab open');
      d.view.fake.setResult('getDraft', () => ({ base: 'draft text' }));
      await d.call('openFileInProjectEditor', d.project, 'gone.md', { root: ROOT });
      d.snap('missing file with a draft');
      await d.call('openFileInProjectEditor', d.project, 'plan.md', { root: ROOT });
      d.snap('plan.md is not made when opened: the plan is in the database, not a project file any more');
    },
  },
  // The header: the actions, the views, the "More Actions" menu.
  header: {
    run: async (d) => {
      await d.draw();
      d.snap('explorer header');
      await d.click('[data-act="refresh"]');
      d.snap('refresh');
      await d.click(d.row('src'));
      await d.click('[data-act="collapse"]');
      d.snap('collapse folders');
      await d.click('[data-act="expand-all"]').catch(() => undefined);
      await d.click('[data-act="more"]');
      d.snap('more actions menu');
      await d.menuItem('Expand All');
      d.snap('expand all');
      await d.click('[data-act="more"]');
      await d.menuItem('Collapse All');
      d.snap('collapse all');
      await d.click('[data-act="open"]');
      d.snap('open folder');
      d.view.fake.setResult('openPath', () => Promise.resolve({ error: 'Cannot open <it>' }));
      await d.click('[data-act="open"]');
      d.snap('open folder fails');
      await d.click('.ws-files-view[data-view="search"]');
      d.snap('search view');
      await d.click('.ws-files-view[data-view="search"]');
      d.snap('search view again');
      await d.click('[data-act="more"]');
      d.snap('search more menu');
      await d.menuItem('Clear Search Results');
      await d.click('[data-act="search-refresh"]');
      await d.click('.ws-files-view[data-view="explorer"]');
      d.snap('back to the explorer');
      await d.call('setFilesSideView', d.project, d.view.document.getElementById('ws-body'), 'bogus');
      d.snap('an unknown view is ignored');
    },
  },
  'new-entries': {
    run: async (d) => {
      await d.draw();
      await d.click('[data-act="new-file"]');
      d.snap('new file dialog');
      await d.cancelDialog();
      d.snap('cancelled');
      await d.click('[data-act="new-file"]');
      await d.type('#ws-prompt-input', 'notes2.md');
      await d.confirmDialog();
      await sleepTick(d);
      d.snap('file created at the root and opened');
      await d.click(d.row('docs'));
      await d.click(d.row('docs/notes.md'));
      await d.click('[data-act="new-folder"]');
      await d.type('#ws-prompt-input', 'deep/er');
      await d.confirmDialog();
      await sleepTick(d);
      d.snap('folder created next to the selected file, with a folder on the way');
      await d.click('[data-act="new-file"]');
      await d.type('#ws-prompt-input', 'README.md');
      await d.confirmDialog();
      await sleepTick(d);
      d.snap('creation fails');
      await d.click(d.row('docs'));
      await d.click('[data-act="new-file"]');
      await d.type('#ws-prompt-input', 'in-docs.md');
      await d.confirmDialog();
      await sleepTick(d);
      d.snap('new file in the selected folder');
    },
  },
  // Context menus: each kind, with the platform's hints.
  'menus-linux': {
    page: { sessions: true },
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      await d.rightClick(d.row('docs/notes.md'));
      d.snap('file menu');
      await d.menuItem('Open With…');
      d.snap('open with submenu');
      await d.closeMenu();
      await d.rightClick(d.row('docs'));
      d.snap('folder menu');
      await d.closeMenu();
      await d.rightClick('#ws-files-list');
      d.snap('root menu');
      await d.closeMenu();
      await d.rightClick(d.row('logo.png'));
      d.snap('file with no preview');
      await d.closeMenu();
      await d.rightClick(d.row('sock'));
      d.snap('entry that is not a file');
      await d.closeMenu();
      await d.click('.ws-files-root[data-root="/code/app"]');
      await d.rightClick(d.row('lib'));
      d.snap('attached folder: folder menu');
      await d.closeMenu();
      await d.rightClick(d.row('app.js'));
      d.snap('attached folder: file menu with Symbols in Node Knowledge');
      await d.menuItem('Add File to Chat');
      d.snap('chats submenu');
      await d.menuItem('Fix <the> cart');
      d.snap('added to a chat');
    },
  },
  'menus-mac': {
    page: { platform: 'darwin' },
    run: async (d) => {
      await d.draw();
      await d.rightClick(d.row('README.md'));
      d.snap('file menu on macOS');
      await d.menuItem('Open With…');
      d.snap('open with submenu on macOS');
      await d.menuItem('Other Application…');
      d.snap('open with another application');
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open With…');
      d.snap('recent applications');
      await d.menuItem('Other');
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open With…');
      await d.menuItem('Default Application');
      d.snap('default application');
      d.view.fake.setResult('openFileExternally', () => Promise.resolve({ ok: false, error: 'No app' }));
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open With…');
      await d.menuItem('Default Application');
      d.snap('default application fails');
      d.view.fake.setResult('openFileWithApp', () => Promise.resolve({ ok: false, error: 'Cannot open with that' }));
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open With…');
      await d.menuItem('Other Application…');
      d.snap('open with fails');
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open With…');
      await d.menuItem('Axiboard Editor');
      d.snap('open with the editor');
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Reveal in Finder');
      d.snap('reveal');
      d.view.fake.setResult('manageProjectEntry', () => Promise.resolve({ ok: false, error: 'Not found <here>' }));
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Reveal in Finder');
      d.snap('reveal fails');
    },
  },
  // Rename, delete, duplicate, copy path, clipboard, compare.
  'file-actions': {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      await d.click(d.row('docs/notes.md'));
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Rename…');
      d.snap('rename dialog');
      await d.type('#ws-prompt-input', 'notes.md');
      await d.confirmDialog();
      d.snap('same name: nothing happens');
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Rename…');
      await d.type('#ws-prompt-input', 'ideas.md');
      await d.confirmDialog();
      await sleepTick(d);
      d.snap('renamed: the open file and the tree follow');
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Rename…');
      await d.type('#ws-prompt-input', 'ideas.md');
      await d.confirmDialog();
      await sleepTick(d);
      d.snap('rename fails');
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Duplicate');
      await sleepTick(d);
      d.snap('duplicated');
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Copy Path');
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Copy Relative Path');
      d.snap('paths copied');
      await d.rightClick(d.row('docs/ideas.md'));
      await d.menuItem('Delete');
      await sleepTick(d);
      d.snap('deleted: its tab closes');
      await d.rightClick(d.row('sock'));
      await d.menuItem('Delete');
      d.snap('delete fails');
      await d.rightClick(d.row('docs'));
      await d.menuItem('New Folder…');
      await d.type('#ws-prompt-input', 'sub');
      await d.confirmDialog();
      await sleepTick(d);
      d.snap('folder from the folder menu');
      await d.rightClick(d.row('docs'));
      await d.menuItem('New File…');
      await d.cancelDialog();
      await d.rightClick(d.row('docs'));
      await d.menuItem('Find in Folder…');
      await d.rightClick('#ws-files-list');
      await d.menuItem('Open in Integrated Terminal');
      await d.rightClick(d.row('docs'));
      await d.menuItem('Open in Integrated Terminal');
      await d.rightClick('#ws-files-list');
      await d.menuItem('Open in File Manager');
      d.snap('folder actions that call the page');
    },
  },
  clipboard: {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Copy');
      d.snap('copied: nothing marked');
      await d.rightClick(d.row('docs'));
      await d.menuItem('Paste');
      await sleepTick(d);
      d.snap('pasted into a folder: name taken');
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Cut');
      d.snap('cut: the row is marked');
      await d.click('.ws-files-root[data-root="/code/app"]');
      await d.rightClick('#ws-files-list');
      await d.menuItem('Paste');
      await sleepTick(d);
      d.snap('moved into an attached folder');
      await d.click(d.row('lib'));
      await d.rightClick(d.row('app.js'));
      await d.menuItem('Paste');
      d.snap('nothing to paste');
      await d.rightClick(d.row('app.js'));
      await d.menuItem('Copy');
      await d.rightClick(d.row('lib/main.js'));
      await d.menuItem('Paste');
      await sleepTick(d);
      d.snap('pasted next to a file');
    },
  },
  compare: {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Select for Compare');
      await d.rightClick(d.row('docs/notes.md'));
      d.snap('the source has no compare item');
      await d.closeMenu();
      await d.rightClick(d.row('docs/a b.md'));
      d.snap('another file offers it');
      await d.menuItem('Compare with Selected');
      await sleepTick(d);
      d.snap('diff view');
      await d.click('.ws-diff-close');
      d.snap('diff closed');
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Compare with Selected');
      await sleepTick(d);
      await d.click(d.row('README.md'));
      d.snap('opening a file closes the diff');
      d.view.fake.setResult('readProjectFile', (_r: string, rel: string) => Promise.resolve(rel === 'docs/a b.md' ? { ok: false, error: 'Gone' } : { ok: true, content: 'x', filePath: `/work/demo/${rel}` }));
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Compare with Selected');
      await sleepTick(d);
      d.snap('compare: a side cannot be read');
      d.view.fake.setResult('readProjectFile', (_r: string, rel: string) => Promise.resolve({ ok: true, content: rel === 'docs/a b.md' ? { binary: true } : 'x', filePath: rel }));
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Compare with Selected');
      await sleepTick(d);
      d.snap('compare: not text');
      d.view.fake.setResult('readProjectFile', (_r: string, _rel: string) => Promise.resolve({ ok: true, content: 'same', filePath: 'x' }));
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Compare with Selected');
      await sleepTick(d);
      d.snap('compare: no differences');
    },
  },
  timeline: {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Open Timeline');
      await sleepTick(d);
      d.snap('timeline of a file');
      await d.click('.ws-timeline-row:nth-of-type(2)');
      await sleepTick(d);
      d.snap('open a change');
      await d.rightClick('.ws-timeline-row:nth-of-type(2)');
      d.snap('timeline row menu');
      await d.menuItem('Open File at This Version');
      await sleepTick(d);
      d.snap('file at a version');
      await d.rightClick('.ws-timeline-row:nth-of-type(3)');
      await d.menuItem('Open Changes');
      await sleepTick(d);
      d.snap('uncommitted change');
      await d.rightClick('.ws-timeline-row:nth-of-type(3)');
      await d.menuItem('Copy Commit ID');
      await d.rightClick('.ws-timeline-row:nth-of-type(2)');
      await d.menuItem('Copy Commit Message');
      await d.rightClick('.ws-timeline-row:nth-of-type(2)');
      await d.menuItem('Show in Git Graph');
      d.snap('show in git graph: the repository is not attached');
      await d.key('.ws-timeline-row:nth-of-type(2)', 'Enter');
      await sleepTick(d);
      await d.click('[data-act="refresh"].ws-files-action[aria-label="Refresh the Timeline"]');
      await sleepTick(d);
      d.snap('refreshed');
      await d.rightClick(d.row('docs'));
      await d.menuItem('Open Timeline');
      await sleepTick(d);
      d.snap('timeline of a folder in an attached repository');
      await d.rightClick('.ws-timeline-row:nth-of-type(2)');
      await d.menuItem('Show in Git Graph');
      await sleepTick(d);
      d.snap('show in git graph');
      await d.click('.ws-timeline-row:nth-of-type(2)');
      d.snap('a folder timeline opens the commit in the graph');
      await d.click('[aria-label="Close the Timeline"]');
      d.snap('timeline closed');
      d.view.fake.setResult('getFileTimeline', () => Promise.resolve({ ok: false, error: 'No <history>' }));
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open Timeline');
      await sleepTick(d);
      d.snap('history error');
      d.view.fake.setResult('getFileTimeline', () => Promise.resolve({ ok: true, repoRoot: null }));
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open Timeline');
      await sleepTick(d);
      d.snap('not in a repository');
      d.view.fake.setResult('getFileTimeline', () => Promise.resolve({ ok: true, repoRoot: ROOT, entries: [] }));
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open Timeline');
      await sleepTick(d);
      d.snap('no commits yet');
      d.view.fake.setResult('getFileTimeline', () => Promise.resolve({ ok: true, repoRoot: ROOT, entries: [{ hash: 'c'.repeat(40), shortHash: 'ccccccc', subject: 'Change', authorName: 'A', authorEmail: 'a@example.com', date: NOW - 100 * 86400_000 * 4 }] }));
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open Timeline');
      await sleepTick(d);
      d.view.fake.setResult('getFileTimelineDiff', () => Promise.resolve({ ok: false, error: 'No diff' }));
      await d.click('.ws-timeline-row');
      await sleepTick(d);
      d.view.fake.setResult('getFileAtCommit', () => Promise.resolve({ ok: false }));
      await d.rightClick('.ws-timeline-row');
      await d.menuItem('Open File at This Version');
      await sleepTick(d);
      d.snap('diff and version errors');
      await d.click('.ws-files-root[data-root="/code/app"]');
      await d.rightClick(d.row('app.js'));
      await d.menuItem('Open Timeline');
      await sleepTick(d);
      d.snap('timeline of a file in another folder');
    },
  },
  chats: {
    page: { sessions: true },
    run: async (d) => {
      await d.draw();
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Add File to Chat');
      await d.menuItem('Second chat');
      d.snap('added to the second chat');
      await d.rightClick(d.row('docs'));
      await d.menuItem(NEW_CHAT_MENU.replace('File', 'Folder'));
      d.snap('folder: new chat submenu');
      await d.menuItem('Codex');
      await sleepTick(d);
      d.snap('new chat started');
      await d.emit('onTerminalData', 'other');
      await d.emit('onTerminalData', 'new-1');
      d.snap('output arrives');
      await d.tick(900);
      d.snap('the mention is typed once the CLI is quiet');
      await d.rightClick(d.row('README.md'));
      await d.menuItem(NEW_CHAT_MENU);
      await d.menuItem('Claude');
      await sleepTick(d);
      await d.tick(20000);
      d.snap('the mention is typed at the deadline');
      d.view.run(win => { (win.sendChatPrefill as Fn)('unknown'); });
      d.snap('nothing waits for an unknown chat');
    },
  },
  'chat-one': {
    page: { sessions: true, project: makeProject(true, [SESSIONS[0] as Session, SESSIONS[2] as Session]) },
    run: async (d) => {
      await d.draw();
      await d.rightClick(d.row('README.md'));
      d.snap('one running chat');
      await d.menuItem('Add File to Chat');
      d.snap('added');
    },
  },
  // Keyboard.
  keyboard: {
    page: { platform: 'darwin' },
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      const first = d.row('docs');
      await d.key(first, 'ArrowDown');
      await d.key(d.row('docs/a b.md'), 'ArrowUp');
      await d.key(first, 'ArrowLeft');
      d.snap('arrow left collapses');
      await d.key(first, 'ArrowRight');
      d.snap('arrow right expands');
      await d.key(first, 'ArrowRight');
      await d.key(d.row('docs/notes.md'), ' ');
      d.snap('space opens a file');
      await d.key(d.row('README.md'), 'Enter', { metaKey: true });
      await d.key(d.row('README.md'), 'ArrowDown', { metaKey: true });
      d.snap('cmd+down');
      await d.key(d.row('README.md'), 'Enter');
      await d.cancelDialog();
      d.snap('enter renames on macOS');
      await d.key(d.row('README.md'), 'F2');
      await d.cancelDialog();
      await d.key(d.row('README.md'), 'c', { metaKey: true });
      d.snap('cmd+c');
      await d.key(d.row('README.md'), 'x', { metaKey: true });
      d.snap('cmd+x marks the row');
      await d.key(d.row('CLAUDE.md'), 'v', { metaKey: true });
      await sleepTick(d);
      d.snap('cmd+v');
      await d.key(d.row('README.md'), 'c', { metaKey: true, altKey: true, shiftKey: true, code: 'KeyC' });
      await d.key(d.row('README.md'), 'c', { metaKey: true, altKey: true, code: 'KeyC' });
      await d.key(d.row('README.md'), 'r', { metaKey: true, altKey: true, code: 'KeyR' });
      d.snap('copy paths and reveal');
      await d.key(d.row('README.md'), 'Enter', { ctrlKey: true });
      await sleepTick(d);
      d.snap('ctrl+enter opens to the side');
      await d.key(d.row('docs'), 'F', { altKey: true, shiftKey: true, code: 'KeyF' });
      await d.key('#ws-files-list', 'F', { altKey: true, shiftKey: true, code: 'KeyF' });
      d.snap('find in folder');
      await d.key(d.row('README.md'), 'ContextMenu');
      d.snap('context menu key');
      await d.closeMenu();
      await d.key('#ws-files-list', 'ContextMenu');
      d.snap('context menu key on the empty tree');
      await d.closeMenu();
      await d.key('#ws-files-list', 'v', { metaKey: true });
      await d.key(d.row('README.md'), 'Backspace', { metaKey: true });
      await sleepTick(d);
      d.snap('cmd+backspace deletes');
      await d.key(d.row('logo.png'), 'Delete');
      d.snap('delete does nothing on macOS');
      await d.key(d.row('CLAUDE.md'), 'Home');
      d.snap('unknown key');
    },
  },
  'keyboard-linux': {
    run: async (d) => {
      await d.draw();
      await d.key(d.row('README.md'), 'Enter');
      await sleepTick(d);
      d.snap('enter opens on Linux');
      await d.key(d.row('docs'), 'Enter');
      d.snap('enter expands');
      await d.key(d.row('README.md'), 'F2');
      await d.cancelDialog();
      await d.key(d.row('README.md'), 'Delete');
      await sleepTick(d);
      d.snap('delete');
      await d.key(d.row('CLAUDE.md'), 'c', { ctrlKey: true });
      await d.key(d.row('docs'), 'v', { ctrlKey: true });
      await sleepTick(d);
      d.snap('ctrl+c, ctrl+v');
      await d.key(d.row('CLAUDE.md'), 'c', { ctrlKey: true, altKey: true, shiftKey: true });
      d.snap('copy relative path');
    },
  },
  // Selection.
  selection: {
    run: async (d) => {
      await d.draw();
      await d.click('[data-act="more"]');
      await d.menuItem('Enable Selection');
      d.snap('selection on');
      await d.click(`${d.row('README.md')} .ws-file-check`);
      await d.click(d.row('docs'));
      d.snap('one ticked');
      await d.key(d.row('CLAUDE.md'), ' ');
      d.snap('ticked with space');
      await d.click('[data-act="more"]');
      d.snap('selection menu');
      await d.menuItem('Invert Selection');
      d.snap('inverted');
      await d.click('[data-act="more"]');
      await d.menuItem('Select All');
      d.snap('all');
      await d.click('[data-act="more"]');
      await d.menuItem('Deselect All');
      d.snap('none');
      await d.click(`${d.row('sock')} .ws-file-check`);
      await d.click(`${d.row('README.md')} .ws-file-check`);
      await d.click('[data-act="more"]');
      await d.menuItem('Delete 2 Selected…');
      await sleepTick(d);
      d.snap('some could not go');
      await d.click(`${d.row('sock')} .ws-file-check`);
      await d.click('[data-act="more"]');
      await d.menuItem('Cancel Selection');
      d.snap('selection cancelled');
      await d.click('[data-act="more"]');
      await d.menuItem('Enable Selection');
      await d.click(`${d.row('CLAUDE.md')} .ws-file-check`);
      await d.click('[data-act="more"]');
      await d.menuItem('Delete 1 Selected…');
      await sleepTick(d);
      d.snap('all went: selection ends');
      d.view.fake.setResult('trashProjectEntries', () => Promise.resolve({ ok: false, error: 'No Trash' }));
      await d.click('[data-act="more"]');
      await d.menuItem('Enable Selection');
      await d.click(`${d.row('docs')} .ws-file-check`);
      await d.click('[data-act="more"]');
      await d.menuItem('Delete 1 Selected…');
      await sleepTick(d);
      d.snap('trash fails');
    },
  },
  // The divider.
  divider: {
    run: async (d) => {
      await d.draw();
      await d.view.run((win) => {
        const container = win.document.querySelector('.ws-files') as HTMLElement;
        const rect = (w: number) => () => ({ width: w, height: 400, left: 0, top: 0, right: w, bottom: 400, x: 0, y: 0, toJSON() { return this; } });
        container.getBoundingClientRect = rect(1000) as never;
        (container.firstElementChild as HTMLElement).getBoundingClientRect = rect(260) as never;
        const handle = win.document.querySelector('.ws-files-divider') as HTMLElement & Record<string, unknown>;
        handle.setPointerCapture = () => undefined;
      });
      d.snap('default');
      await d.view.run((win) => {
        const handle = win.document.querySelector('.ws-files-divider') as unknown as Record<string, (e?: unknown) => void>;
        const event = (extra: object) => ({ button: 0, pointerId: 1, clientX: 260, preventDefault() {}, ...extra });
        handle.onpointerdown?.(event({ button: 2 }));
        handle.onpointermove?.(event({ clientX: 400 }));
        handle.onpointerdown?.(event({}));
        handle.onpointermove?.(event({ clientX: 340 }));
      });
      d.snap('dragging');
      await d.view.run((win) => {
        const handle = win.document.querySelector('.ws-files-divider') as unknown as Record<string, (e?: unknown) => void>;
        handle.onpointermove?.({ clientX: 5000 });
        handle.onlostpointercapture?.();
        handle.onlostpointercapture?.();
      });
      d.snap('too far: limited, then released');
      await d.key('.ws-files-divider', 'ArrowLeft');
      await d.key('.ws-files-divider', 'ArrowRight');
      await d.key('.ws-files-divider', 'ArrowRight');
      await d.key('.ws-files-divider', 'x');
      d.snap('arrow keys');
      d.view.localStorage.dump();
      await d.draw();
      d.snap('drawn again: the saved width is taken');
    },
  },
  'divider-saved': {
    page: { results: {} },
    run: async (d) => {
      await d.view.run((win) => { win.localStorage.setItem('project-files-tree-width:p1', '320'); });
      await d.draw();
      d.snap('saved width applied');
      await d.view.run((win) => { win.localStorage.setItem('project-files-tree-width:p1', 'wide'); });
      await d.draw();
      d.snap('an invalid saved width is ignored');
    },
  },
  // The side editor and views drawn again.
  'side-editor': {
    run: async (d) => {
      await d.draw();
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open to the Side');
      await sleepTick(d);
      d.snap('open to the side');
      await d.click(d.row('docs'));
      await d.click(d.row('docs/notes.md'));
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Open to the Side');
      await sleepTick(d);
      d.snap('another file to the side');
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Open to the Side');
      await sleepTick(d);
      d.snap('the same file again');
      await d.draw();
      d.snap('drawn again: the editors and the side editor are put back');
      await d.rightClick(d.row('logo.png'));
      d.snap('no side item for an unviewable file');
      await d.closeMenu();
      await d.call('closeSideEditor', { discard: true });
      d.snap('side editor closed');
      await d.call('openFileToSide', d.project, ROOT, 'logo.png');
      d.snap('side: a file without preview');
      await d.call('openFileToSide', d.project, ROOT, 'missing.md');
      d.snap('side: a missing file');
    },
  },
  'file-follows': {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      await d.click(d.row('docs/notes.md'));
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open to the Side');
      await sleepTick(d);
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Select for Compare');
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Copy');
      await d.call('openTimeline', d.project, ROOT, { name: 'notes.md', relativePath: 'docs/notes.md', type: 'file' });
      await sleepTick(d);
      d.snap('before: file open, side editor, compare source, clipboard, timeline');
      await d.call('applyProjectFileAction', { ok: true, action: 'rename', projectPath: ROOT, relativePath: 'docs', newRelativePath: 'text', filePath: `${ROOT}/docs`, newFilePath: `${ROOT}/text` });
      d.snap('a folder renamed');
      await d.call('applyProjectFileAction', { ok: true, action: 'trash', projectPath: ROOT, relativePath: 'README.md', filePath: `${ROOT}/README.md` });
      d.snap('the side file trashed');
      await d.call('applyProjectFileAction', { ok: true, action: 'trash', projectPath: ROOT, relativePath: 'text', filePath: `${ROOT}/text` });
      d.snap('the folder trashed: tabs, timeline, compare source and clipboard go');
      await d.call('applyProjectFileAction', { ok: true, action: 'create', projectPath: ROOT, relativePath: 'new.md', filePath: `${ROOT}/new.md` });
      d.snap('a created file only refreshes the listings');
      await d.call('applyProjectFileAction', { ok: true, action: 'move', projectPath: ROOT, relativePath: 'src', newProjectPath: APP, newRelativePath: 'src', filePath: `${ROOT}/src`, newFilePath: `${APP}/src` });
      d.snap('moved into another folder');
    },
  },
  // The project's window, and revealing a file in the tree.
  reveal: {
    run: async (d) => {
      await d.draw();
      await d.view.run(win => { (win.revealInProjectTree as Fn)(d.project, ROOT, 'src/util/helpers.ts'); });
      for (let i = 0; i < 4; i++) await d.view.settle();
      d.snap('revealed: folders open, file selected and in sight');
      const reveal = await d.view.run(win => (win.projectTreeReveal as Fn)({ path: `${ROOT}/docs/notes.md`, data: { projectId: 'p1', root: ROOT } })) as unknown;
      d.snap(`tree reveal for a tab: ${typeof reveal}`);
      const hidden = await d.view.run(win => (win.projectTreeReveal as Fn)({ path: `${ROOT}/.git/config`, data: {} })) as unknown;
      const outside = await d.view.run(win => (win.projectTreeReveal as Fn)({ path: '/elsewhere/a.md', data: {} })) as unknown;
      d.snap(`no reveal for a hidden or outside file: ${typeof hidden}, ${typeof outside}`);
    },
  },
  'project-window': {
    page: { windowQuery: '?projectWindow=p1&tab=files' },
    run: async (d) => {
      // The main window left its view in the shared storage.
      await d.view.run((win) => {
        win.localStorage.setItem('projectWindowFiles:p1', JSON.stringify({
          at: pageNow(win), root: APP,
          trees: [{ root: ROOT, expanded: ['docs'], selected: 'docs/notes.md' }, { root: APP, expanded: ['lib'], selected: 'lib/main.js' }],
          files: [{ path: `${APP}/lib/main.js` }], side: { root: ROOT, rel: 'README.md' },
        }));
      });
      await d.view.run(win => { win.dispatchEvent(Object.assign(new (win as unknown as { Event: typeof Event }).Event('storage'), { key: 'projectWindowFiles:p1', newValue: '1' })); });
      await sleepTick(d);
      d.snap('the window took the main window\'s view');
      await d.view.run((win) => { win.localStorage.setItem('projectWindowFiles:p1', JSON.stringify({ at: pageNow(win) - 120000, root: APP, trees: [], files: [] })); });
      await d.view.run(win => { win.dispatchEvent(Object.assign(new (win as unknown as { Event: typeof Event }).Event('storage'), { key: 'projectWindowFiles:p1', newValue: '1' })); });
      d.snap('an old view is dropped');
      await d.view.run(win => { win.dispatchEvent(Object.assign(new (win as unknown as { Event: typeof Event }).Event('storage'), { key: 'other', newValue: '1' })); });
      await d.view.run(win => { win.dispatchEvent(Object.assign(new (win as unknown as { Event: typeof Event }).Event('storage'), { key: 'projectWindowFiles:p1', newValue: null })); });
      d.snap('other keys and removals are ignored');
      await d.draw();
      await d.call('openFileInProjectEditor', d.project, 'README.md', { root: ROOT });
      await d.call('revealInProjectTree', d.project, ROOT, 'docs/notes.md');
      await sleepTick(d);
      d.snap('reveal in the project window');
      const key = await d.view.run(win => (win.projectEditorStorageKey as Fn)('p9')) as string;
      d.snap(`storage key: ${key}`);
    },
  },
  'main-window': {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      await d.click(d.row('docs/notes.md'));
      await d.view.run((win) => { win.localStorage.setItem('editorTabs:project:p1', JSON.stringify({ files: [{ path: `${ROOT}/docs/notes.md` }] })); });
      await d.call('leaveFilesViewForWindow', d.project);
      d.snap('the view left for the project window');
      await d.view.run((win) => { win.localStorage.setItem('editorTabs:project:p1', '{bad'); });
      await d.call('leaveFilesViewForWindow', d.project);
      d.snap('unreadable tabs');
      const all = await d.view.run(win => (win.allProjectEditors as Fn)()) as unknown[];
      d.snap(`editors of every project: ${all.length}`);
      await d.call('revealInProjectTree', d.project, APP, 'lib/main.js');
      await sleepTick(d);
      d.snap('reveal in the main window selects the project and the tab');
    },
  },
  'editor-saves': {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('CLAUDE.md'));
      const made = await d.view.run(win => ((win as unknown as { eval(code: string): unknown }).eval('projectEditors') as Map<string, unknown>).has('p1'));
      d.snap(`editor made: ${made}`);
      const panel = { open: (...a: unknown[]) => { d.rec.log.push(['panel.open', ...a]); } };
      const save = (ed: unknown, filePath: string, content: string, options: unknown) => d.view.run(win => (win.saveProjectEditorFile as Fn)(ed, filePath, content, options));
      await save({ projectId: 'p1', root: ROOT, rel: 'CLAUDE.md', panel }, `${ROOT}/CLAUDE.md`, 'new brief', { keep: 1 });
      d.snap('the brief is saved through save-project-brief');
      d.setResult('saveProjectBrief', () => Promise.resolve({ ok: true, content: 'restored brief' }));
      await save({ projectId: 'p1', root: ROOT, rel: 'CLAUDE.md', panel }, `${ROOT}/CLAUDE.md`, 'new brief', {});
      d.snap('the brief comes back with its block restored');
      await save({ projectId: 'p1', root: ROOT, rel: 'plan.md', panel }, `${ROOT}/plan.md`, 'a plan', {});
      d.snap('a plan.md in the project folder is saved as any file: the plan meta does not follow it');
      d.setResult('saveFileForPanel', () => Promise.resolve({ ok: false, error: 'Disk <full>' }));
      const failed = await save({ projectId: 'p1', root: ROOT, rel: 'a.md', panel }, `${ROOT}/a.md`, 'x', {});
      d.snap(`a failed save: ${JSON.stringify(failed)}`);
      const none = await save(null, 'x', 'y', {});
      d.snap(`no editor: ${JSON.stringify(none)}`);
      d.setResult('saveProjectBrief', () => Promise.resolve({ error: 'Cannot write <brief>' }));
      const bad = await save({ projectId: 'p1', root: ROOT, rel: 'AGENTS.md', panel }, `${ROOT}/AGENTS.md`, 'x', {});
      d.snap(`a failed brief save: ${JSON.stringify(bad)}`);
    },
  },
};
