// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page around the tab in its goldens (files-tab.drive.ts): the stand-ins of what
// projects-view.js, the app shell and the viewers give it, which record what it asks.
import { escapeHtml, shellEscape } from '../../ui/utils';
import { fakeClasses } from './files-tab.drive-fakes';
import { APP, ROOT, makeProject } from './files-tab.drive-model';
import type { FsModel, Project, Session } from './files-tab.drive-model';

export interface PageOpts {
  platform?: string;
  project?: Project;
  sessions?: boolean;
  windowQuery?: string;
  fsModel?: FsModel;
  results?: Record<string, unknown>;
}

const proxyIcons = (prefix: string) => new Proxy({}, { get: (_t, name) => (size?: number) => `<i class="${prefix}-${String(name)}-${size ?? ''}"></i>` });

/** A DOM node is logged as {} (what its own enumerable properties were when the page's HTML was strings): React keeps its bookkeeping on the nodes it owns, which is no part of what was asked of the stand-in. */
function logged(a: unknown): unknown {
  if (typeof a === 'function') return '[fn]';
  return a && typeof a === 'object' && 'nodeType' in a ? {} : a;
}

type Rec = (name: string) => (...args: unknown[]) => void;

function projectGlobals(project: Project, rec: Rec): Record<string, unknown> {
  return {
    projectsUi: { files: new Map<string, unknown>() },
    cachedProjectTreeAll: { projects: [project] },
    selectedProject: () => project,
    findTreeProject: (id: string) => (id === project.id ? project : null),
    pathBasename: (p: string) => {
      const parts = p.split(/[\\/]/).filter(Boolean);
      return parts[parts.length - 1] || p;
    },
    folderChipLabel: (_p: Project, f: { path: string }) => `chip ${f.path.split('/').pop()}`,
    fileKey: (p: Project, name: string) => `${p.id}:${name}`,
    renderPlanMeta: rec('renderPlanMeta'),
    renderOverview: rec('renderOverview'),
    showProjectTab: rec('showProjectTab'),
    selectProject: rec('selectProject'),
    setProjectGitView: rec('setProjectGitView'),
    activeTab: 'sessions',
    launchTargetFor: (p: Project) => ({ projectPath: p.root, projectId: p.id, kind: 'project' }),
  };
}

function sessionGlobals(opts: PageOpts, log: unknown[], rec: Rec): Record<string, unknown> {
  return {
    projectSessionsAll: (p: Project) => p.sessions,
    sessionTitle: (s: Session) => s.title,
    cliIcon: (s: Session, size = 14) => `<i class="cli-${s.runtime}-${size}"></i>`,
    activePtyIds: new Set(opts.sessions ? ['s1', 's2', 's3'] : []),
    sessionEventTime: (s: Session) => Date.parse(s.modified),
    openSession: rec('openSession'),
    launchTerminalSession: rec('launchTerminalSession'),
    resolveDefaultSessionOptions: (target: unknown) => {
      log.push(['resolveDefaultSessionOptions', target]);
      return Promise.resolve({ model: 'default' });
    },
    launchNewSession: (target: unknown, options: unknown) => {
      log.push(['launchNewSession', target, options]);
      return Promise.resolve('new-1');
    },
    openFileInWindow: rec('openFileInWindow'),
  };
}

function toolGlobals(log: unknown[], rec: Rec): Record<string, unknown> {
  const gitState: Record<string, unknown> = { selectedRepos: [], rows: [], repositories: null };
  return {
    flushViewerDrafts: rec('flushViewerDrafts'),
    knIsAttached: (_p: Project, root: string) => root === APP,
    knOpenFileSymbols: rec('knOpenFileSymbols'),
    gitGraphState: (id: string) => {
      log.push(['gitGraphState', id]);
      return gitState;
    },
    gitGraphSaveUiPrefs: rec('gitGraphSaveUiPrefs'),
    gitGraphFocusPending: rec('gitGraphFocusPending'),
    renderProjectGitGraphTab: () => undefined,
    openFilesSearch: rec('openFilesSearch'),
    focusFilesSearch: rec('focusFilesSearch'),
    filesSearchHeadHandlers: () => ({
      'search-refresh': rec('search-refresh'),
      'search-clear': rec('search-clear'),
      'search-collapse': rec('search-collapse'),
    }),
    renderFilesSearch: (_p: Project, root: string, el: HTMLElement) => {
      log.push(['renderFilesSearch', root]);
      el.textContent = `search in ${root}`;
    },
    applyFilesViewFileAction: rec('applyFilesViewFileAction'),
    applyBrowserFileAction: rec('applyBrowserFileAction'),
    canManageBrowserEntry: (root: string, rel: string) => !(root === ROOT && rel === 'docs/busy.md'),
  };
}

/** A viewer's element, as the stand-in of one puts it in `host`. */
function viewerStub(host: HTMLElement, kind: string, path: string): void {
  const stub = host.ownerDocument.createElement('div');
  stub.className = 'viewer-stub';
  stub.dataset.kind = kind;
  stub.dataset.path = path;
  host.replaceChildren(stub);
}

function viewerGlobals(log: unknown[]): Record<string, unknown> {
  const destroyable = (path: string) => ({ destroy: () => log.push(['viewer:destroy', path]) });
  return {
    createUnifiedMergeViewer: (host: HTMLElement, before: string, after: string, { filename: path, ...options }: { filename: string }) => {
      log.push(['createUnifiedMergeViewer', path, before, after, options]);
      viewerStub(host, 'diff', path);
      return destroyable(path);
    },
    createReadOnlyViewer: (host: HTMLElement, content: string, path: string) => {
      log.push(['createReadOnlyViewer', path, content]);
      viewerStub(host, 'file', path);
      return destroyable(path);
    },
  };
}

const HARNESS_LABELS: Partial<Record<string, string>> = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode' };

/** The pure helpers and icons of the page. */
function iconGlobals(): Record<string, unknown> {
  return {
    escapeHtml,
    shellEscape,
    LAUNCH_CLIS: ['claude', 'codex', 'opencode'],
    harnessLabel: (id: string) => HARNESS_LABELS[id] || id,
    harnessIcon: (id: string, size = 14, cls = '') => {
      const extra = cls ? ` ${cls}` : '';
      return `<i class="harness-${id}-${size}${extra}"></i>`;
    },
    cliIconClass: (id: string) => (id && id !== 'claude' ? `${id}-icon` : ''),
    PICONS: proxyIcons('picon'),
    ICONS: proxyIcons('icon'),
    fileIconHtml: (name: string, o?: { dir?: boolean; open?: boolean }) => `<i class="fi" data-name="${name}"${o?.dir ? ' data-dir' : ''}${o?.open ? ' data-open' : ''}></i>`,
  };
}

/** The names the Files tab reads from the page, as a map to define on the window. */
export function pageGlobals(opts: PageOpts, log: unknown[]): Record<string, unknown> {
  const project = opts.project ?? makeProject();
  const { FakePanel, FakeEditorTabs } = fakeClasses(log);
  const rec: Rec =
    (name) =>
    (...args) => {
      log.push([name, ...args.map(logged)]);
    };
  return {
    ...projectGlobals(project, rec),
    ...sessionGlobals(opts, log, rec),
    ...toolGlobals(log, rec),
    ...viewerGlobals(log),
    ...iconGlobals(),
    ViewerPanel: FakePanel,
    EditorTabs: FakeEditorTabs,
  };
}

/** The names the TypeScript module also reads as bare globals of the test's realm (the page's own are lexical or window properties). */
export const BARE_NAMES = [
  'projectsUi',
  'cachedProjectTreeAll',
  'selectedProject',
  'findTreeProject',
  'folderChipLabel',
  'fileKey',
  'renderPlanMeta',
  'renderOverview',
  'showProjectTab',
  'selectProject',
  'setProjectGitView',
  'activeTab',
  'launchTargetFor',
  'projectSessionsAll',
  'sessionTitle',
  'cliIcon',
  'activePtyIds',
  'sessionEventTime',
  'openSession',
  'launchTerminalSession',
  'resolveDefaultSessionOptions',
  'launchNewSession',
  'openFileInWindow',
  'flushViewerDrafts',
  'knIsAttached',
  'knOpenFileSymbols',
  'gitGraphState',
  'gitGraphSaveUiPrefs',
  'gitGraphFocusPending',
  'renderProjectGitGraphTab',
  'openFilesSearch',
  'focusFilesSearch',
  'filesSearchHeadHandlers',
  'renderFilesSearch',
  'applyFilesViewFileAction',
  'applyBrowserFileAction',
  'canManageBrowserEntry',
  'createUnifiedMergeViewer',
  'createReadOnlyViewer',
  'PICONS',
  'ICONS',
  'fileIconHtml',
  'ViewerPanel',
  'EditorTabs',
  'projectViewer',
  'LAUNCH_CLIS',
  'harnessLabel',
  'harnessIcon',
  'cliIconClass',
  'PROJECT_WINDOW',
  'SESSION_WINDOW',
  'escapeHtml',
  'shellEscape',
  'pathBasename',
  'CSS',
  'FileSelection',
  'showContextMenu',
  'showPromptDialog',
  'projectEntryPath',
  'remapFileActionPath',
  'remapFileActionRelative',
  'openUnsupportedFile',
];
