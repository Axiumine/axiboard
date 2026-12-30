// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's vitest world: the page's neighbours as stand-ins that record their calls (importing this file
// mocks them for the test file that imports it first), a DOM scaffold with the geometry jsdom lacks, and the sessions
// the page draws. The overview modules themselves (overview, closed, dock, groups, pan, panel, the model) are real.
import { vi } from 'vitest';
import { openSessions, pendingSessions, sessionBusyState, attentionSessions, responseReadySessions, app, sessionMap } from '../src/renderer/app/shell/state';
import { overviewPage, ovScopes, ovState } from '../src/renderer/views/overview/overview';
import { gridCards } from '../src/renderer/views/grid/grid-view';
import { overviewLeftOut, overviewSearchKept, setOverviewSearch } from '../src/renderer/views/overview/panel';
import { must, byName } from './must';
import { partly, unchecked } from './stand-in';

const hoisted = vi.hoisted(() => ({
  // A stand-in module: the names given, and a no-op function for any other name a neighbour imports (the real module is
  // never loaded: its imports lead back to the overview, and they would bind to the real one).
  over: (extra: Record<string, unknown>): Record<string, unknown> =>
    new Proxy(extra, {
      get(target, key: string | symbol): unknown {
        if (key in target) return Reflect.get(target, key);
        if (typeof key === 'symbol' || key === 'then' || key === '__esModule') return undefined;
        const stub = vi.fn();
        target[key] = stub;
        return stub;
      },
      has: () => true,
    }),
  showContextMenu: vi.fn(),
  openContextMenu: vi.fn((): unknown => null),
  fitAndScroll: vi.fn(),
  showSession: vi.fn(),
  wrapShowSession: vi.fn(),
  platformIsMac: vi.fn(() => false),
  leaveProjectCards: vi.fn(),
  refreshSessionsBar: vi.fn(),
  hideAllViewers: vi.fn(),
  showProjectHome: vi.fn(),
  activeTaskView: vi.fn((): unknown => null),
  leaveTaskLogView: vi.fn(),
  findProject: vi.fn((): unknown => null),
  runningTaskCount: vi.fn(() => 0),
  showTaskPopover: vi.fn(),
  popOutSession: vi.fn(),
  sessionWindowMenuItems: vi.fn((): unknown[] => []),
  closeCommandPalette: vi.fn(),
  commandPaletteOpenAt: vi.fn(() => false),
  openCommandPalette: vi.fn(),
  openPromptImprover: vi.fn(),
  promptImproverMade: vi.fn(() => true),
  sessionCanImprove: vi.fn(() => true),
  sessionHasCommandCatalog: vi.fn(() => true),
  confirmAndStopSession: vi.fn(),
  updateRunningIndicators: vi.fn(),
  setActiveSession: vi.fn(),
  clearNotifications: vi.fn(),
  loadProjects: vi.fn(() => Promise.resolve()),
  sessionMenuItems: vi.fn<(session: unknown) => unknown[]>(() => []),
  newSessionItems: vi.fn((): unknown[] => []),
  projectMenuItems: vi.fn((): unknown[] => []),
  launchChip: vi.fn((): unknown => null),
  launchGroupOf: vi.fn((): unknown => ({ key: 'none', label: 'None' })),
  openSession: vi.fn(() => Promise.resolve()),
  scheduleMenuItems: vi.fn((): unknown[] => []),
  schedulesForFolder: vi.fn((): unknown[] => []),
  showScheduleDialog: vi.fn(),
  settingsMain: vi.fn((): unknown => null),
  archiveFolderSessions: vi.fn(),
  hideWorktree: vi.fn(),
  repoWebLinks: vi.fn((): Record<string, unknown> => ({})),
  showNewSessionPopover: vi.fn(),
  splitKindItems: vi.fn<(session: unknown, start: (kind: string) => unknown) => unknown[]>(() => []),
  splitSession: vi.fn<(id: string, options: Record<string, unknown>) => Promise<null>>(() => Promise.resolve(null)),
  helpers: {
    projectForSession: vi.fn<(session: unknown) => unknown>(() => null),
    projectRootLabel: vi.fn((): unknown => null),
    sessionTitle: vi.fn((session: { name?: string }): string => session.name ?? ''),
    rememberProjectSession: vi.fn(),
    saveProjectsUi: vi.fn(),
    currentLaunchIndex: vi.fn((): unknown => null),
    findTreeProject: vi.fn((): unknown => null),
  },
  ui: { selectedProjectId: null as string | null },
}));

vi.mock('../src/renderer/ui/context-menu', () => hoisted.over({ showContextMenu: hoisted.showContextMenu, openContextMenu: hoisted.openContextMenu }));
vi.mock('../src/renderer/terminal/terminal-manager', () =>
  hoisted.over({
    fitAndScroll: hoisted.fitAndScroll,
    showSession: hoisted.showSession,
    wrapShowSession: hoisted.wrapShowSession,
    platformIsMac: hoisted.platformIsMac,
  }),
);
vi.mock('../src/renderer/views/sessions-tab/sessions-tab', () => hoisted.over({ leaveProjectCards: hoisted.leaveProjectCards, refreshSessionsBar: hoisted.refreshSessionsBar }));
vi.mock('../src/renderer/views/plans/controller', () => hoisted.over({ hideAllViewers: hoisted.hideAllViewers }));
vi.mock('../src/renderer/views/project-page/routing', () => hoisted.over({ showProjectHome: hoisted.showProjectHome }));
vi.mock('../src/renderer/views/task-runner/task-runner', () =>
  hoisted.over({
    activeTaskView: hoisted.activeTaskView,
    leaveTaskLogView: hoisted.leaveTaskLogView,
    findProject: hoisted.findProject,
    runningTaskCount: hoisted.runningTaskCount,
    showTaskPopover: hoisted.showTaskPopover,
  }),
);
vi.mock('../src/renderer/views/session-window/host', () => hoisted.over({ popOutSession: hoisted.popOutSession, sessionWindowMenuItems: hoisted.sessionWindowMenuItems }));
vi.mock('../src/renderer/views/commands/page-calls', () =>
  hoisted.over({
    closeCommandPalette: hoisted.closeCommandPalette,
    commandPaletteOpenAt: hoisted.commandPaletteOpenAt,
    openCommandPalette: hoisted.openCommandPalette,
    openPromptImprover: hoisted.openPromptImprover,
    promptImproverMade: hoisted.promptImproverMade,
    sessionCanImprove: hoisted.sessionCanImprove,
    sessionHasCommandCatalog: hoisted.sessionHasCommandCatalog,
  }),
);
vi.mock('../src/renderer/app/shell/running', () => hoisted.over({ confirmAndStopSession: hoisted.confirmAndStopSession, updateRunningIndicators: hoisted.updateRunningIndicators }));
vi.mock('../src/renderer/app/shell/core', () => hoisted.over({ setActiveSession: hoisted.setActiveSession }));
vi.mock('../src/renderer/app/shell/activity', () =>
  hoisted.over({
    clearNotifications: hoisted.clearNotifications,
    sessionEventTime: (session: { modified?: string }) => Date.parse(session.modified ?? '') || 0,
  }),
);
vi.mock('../src/renderer/app/shell/projects', () => hoisted.over({ loadProjects: hoisted.loadProjects }));
vi.mock('../src/renderer/views/projects/menus-items', () =>
  hoisted.over({
    sessionMenuItems: hoisted.sessionMenuItems,
    newSessionItems: hoisted.newSessionItems,
    projectMenuItems: hoisted.projectMenuItems,
  }),
);
vi.mock('../src/renderer/views/projects/session-launches', () => hoisted.over({ launchChip: hoisted.launchChip, launchGroupOf: hoisted.launchGroupOf }));
vi.mock('../src/renderer/app/shell/open-session', () => hoisted.over({ openSession: hoisted.openSession }));
vi.mock('../src/renderer/views/schedules/schedule-menus', () => hoisted.over({ scheduleMenuItems: hoisted.scheduleMenuItems }));
vi.mock('../src/renderer/views/schedules/schedules-model', () => hoisted.over({ schedulesForFolder: hoisted.schedulesForFolder }));
vi.mock('../src/renderer/views/schedules/ScheduleDialog', () => hoisted.over({ showScheduleDialog: hoisted.showScheduleDialog }));
vi.mock('../src/renderer/views/settings/SettingsPanel', () => hoisted.over({ settingsMain: hoisted.settingsMain }));
vi.mock('../src/renderer/views/sidebar/sessions/actions', () => hoisted.over({ archiveFolderSessions: hoisted.archiveFolderSessions, hideWorktree: hoisted.hideWorktree }));
vi.mock('../src/renderer/views/project-env/island', () => hoisted.over({ repoWebLinks: hoisted.repoWebLinks }));
vi.mock('../src/renderer/views/dialogs/new-session-popover', () => hoisted.over({ showNewSessionPopover: hoisted.showNewSessionPopover }));
vi.mock('../src/renderer/views/project-flows/island', () =>
  hoisted.over({
    projectFlows: () => ({ isProjectSnoozed: () => false, confirmStopWork: vi.fn(() => Promise.resolve(true)), stopRunningWork: vi.fn(() => Promise.resolve()) }),
  }),
);
vi.mock('../src/renderer/views/split/session-split', () => hoisted.over({ splitKindItems: hoisted.splitKindItems, splitSession: hoisted.splitSession }));
vi.mock('../src/renderer/views/projects/helpers-island', () =>
  hoisted.over({
    projectHelpers: () => hoisted.helpers,
    projectsUi: () => hoisted.ui,
  }),
);

/** The stand-ins, to program and to read. */
export const mocks = hoisted;

// ---- Geometry and the browser parts jsdom lacks ----

/** What the scenarios change in the page's geometry (the cards area's size, the columns the cards lay out in). */
export const geometry = { cols: 2, width: 1000, height: 600 };

/** The observers the page makes, to fire by hand. */
export const observers = {
  resize: [] as { callback: ResizeObserverCallback; seen: Element[] }[],
  intersection: [] as { callback: IntersectionObserverCallback; seen: Element[] }[],
};

class FakeResizeObserver {
  readonly seen: Element[] = [];
  readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    observers.resize.push(this);
  }
  observe(target: Element): void {
    this.seen.push(target);
  }
  unobserve(target: Element): void {
    this.seen.splice(this.seen.indexOf(target), 1);
  }
  disconnect(): void {
    this.seen.length = 0;
  }
}

class FakeIntersectionObserver {
  readonly seen: Element[] = [];
  readonly callback: IntersectionObserverCallback;
  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    observers.intersection.push(this);
  }
  observe(target: Element): void {
    this.seen.push(target);
  }
  unobserve(target: Element): void {
    this.seen.splice(this.seen.indexOf(target), 1);
  }
  disconnect(): void {
    this.seen.length = 0;
  }
}

const isCards = (node: Element): boolean => node.classList.contains('ov-cards');

/** Installs the geometry and the missing browser parts once per test file. */
export function installBrowserParts(): void {
  const proto = byName(HTMLElement.prototype);
  proto.getBoundingClientRect = function (this: HTMLElement) {
    const list = this.closest('.ov-cards');
    if (this.classList.contains('ov-card') && list) {
      const all = [...list.querySelectorAll('.ov-card')];
      const i = all.indexOf(this);
      const left = (i % geometry.cols) * 300;
      const top = Math.floor(i / geometry.cols) * 200;
      return { left, top, width: 280, height: 180, right: left + 280, bottom: top + 180, x: left, y: top, toJSON: () => ({}) };
    }
    return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) };
  };
  Object.defineProperty(proto, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return isCards(this) ? geometry.width : 0;
    },
  });
  Object.defineProperty(proto, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return isCards(this) ? geometry.height : 0;
    },
  });
  Object.defineProperty(proto, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('ov-group-header') ? 28 : 0;
    },
  });
  const realStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((node: Element, pseudo?: string | null) => (isCards(node) ? partly<CSSStyleDeclaration>({ paddingLeft: '8px', paddingRight: '8px', paddingTop: '8px', paddingBottom: '8px' }) : realStyle(node, pseudo)));
  proto.scrollIntoView = vi.fn();
  proto.setPointerCapture = vi.fn();
  byName(document).elementsFromPoint = vi.fn(() => []);
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  vi.stubGlobal('CSS', { escape: (text: string) => text });
}

// ---- The page ----

const PAGE = `
<div id="sidebar"><button class="sidebar-tab" data-tab="projects"></button><button class="sidebar-tab active" data-tab="sessions"></button></div>
<div id="main">
  <div id="placeholder"></div>
  <div id="jsonl-viewer"></div>
  <div id="terminal-area"><div id="terminal-header"></div><div id="terminals"></div></div>
</div>`;

/** The clock the sessions are made against. */
export const BASE_TIME = Date.UTC(2025, 11, 31, 12, 0, 0);
export const FOLDERS = ['/demo/alpha', '/demo/beta', '/demo/alpha/.claude/worktrees/spike', '/demo/gamma'];
export const PROJECTS = [
  { id: 'p1', name: 'Alpha app', path: '/demo/alpha' },
  { id: 'p2', name: 'Beta site', path: '/demo/beta' },
];

export interface DemoSession {
  sessionId: string;
  name: string;
  projectPath: string;
  runtime: string;
  modified: string;
  [key: string]: unknown;
}

/** Session `i`: folders and runtimes in a fixed pattern, one hour apart. */
export function makeSession(i: number, more: Record<string, unknown> = {}): DemoSession {
  return {
    sessionId: `S${i + 1}-0000`,
    name: `Session ${i + 1}`,
    projectPath: FOLDERS[i % FOLDERS.length] ?? '/demo/alpha',
    runtime: i % 3 === 2 ? 'codex' : 'claude',
    modified: new Date(BASE_TIME - i * 3600_000).toISOString(),
    messageCount: 3 + i,
    ...more,
  };
}

export type DemoState = 'running' | 'busy' | 'attention' | 'ready' | 'stopped' | 'closed';

/** A terminal for the session, in #terminals, as createTerminalEntry leaves it. */
export function openTerminal(session: DemoSession, closed = false): HTMLElement {
  const element = document.createElement('div');
  element.className = 'terminal-container';
  element.dataset.sessionId = session.sessionId;
  const input = document.createElement('textarea');
  input.className = 'xterm-helper-textarea';
  element.appendChild(input);
  must(document.getElementById('terminals')).appendChild(element);
  sessionMap().set(session.sessionId, session);
  openSessions.set(session.sessionId, unchecked({ session, element, closed, terminal: { focus: vi.fn(() => input.focus()) } }));
  return element;
}

/** Puts a session in the state a test wants. */
export function setState(id: string, next: DemoState): void {
  const live = next !== 'stopped' && next !== 'closed';
  if (live) app.activePtyIds.add(id);
  else app.activePtyIds.delete(id);
  if (next === 'busy') sessionBusyState.set(id, true);
  else sessionBusyState.delete(id);
  if (next === 'attention') attentionSessions.add(id);
  else attentionSessions.delete(id);
  if (next === 'ready') responseReadySessions.add(id);
  else responseReadySessions.delete(id);
  const entry = openSessions.get(id);
  if (entry) Object.assign(entry, { closed: next === 'stopped' });
}

/** The folders list the page reads (app.cachedAllProjects), rebuilt from the sessions known. */
export function syncFolders(): void {
  const all = unchecked<DemoSession[]>([...sessionMap().values()]);
  const paths = [...new Set(all.map((session) => session.projectPath))];
  app.cachedAllProjects = paths.map((projectPath) => ({ projectPath, folder: projectPath.replace(/\//g, '-'), sessions: all.filter((s) => s.projectPath === projectPath) }));
}

/** `count` sessions, each with a terminal in the state `state(i)` (default: a mix), or none for 'closed'. */
export function demoSessions(count: number, state: (i: number) => DemoState = (i) => (['running', 'busy', 'running', 'attention', 'stopped', 'ready'] as const)[i % 6] ?? 'running'): DemoSession[] {
  const made: DemoSession[] = [];
  for (let i = 0; i < count; i++) {
    const session = makeSession(i);
    const next = state(i);
    sessionMap().set(session.sessionId, session);
    if (next !== 'closed') openTerminal(session, next === 'stopped');
    setState(session.sessionId, next);
    made.push(session);
  }
  syncFolders();
  return made;
}

/** A clean page and clean stand-ins: call before each test. */
export function resetWorld(): void {
  document.body.replaceChildren(...new DOMParser().parseFromString(PAGE, 'text/html').body.childNodes);
  localStorage.clear();
  sessionStorage.clear();
  openSessions.clear();
  pendingSessions.clear();
  sessionMap().clear();
  gridCards().clear();
  sessionBusyState.clear();
  attentionSessions.clear();
  responseReadySessions.clear();
  app.activePtyIds = new Set();
  app.cachedAllProjects = [];
  app.cachedProjectTreeAll = { projects: PROJECTS.map((project) => ({ ...project, root: project.path, sessions: [] })) };
  app.activeSessionId = null;
  app.activeTab = 'sessions';
  app.visibleSessionCount = 10;
  app.sessionMaxAgeDays = 36500;
  app.projectsChangedWhileAway = false;
  geometry.cols = 2;
  geometry.width = 1000;
  geometry.height = 600;
  observers.resize.length = 0;
  observers.intersection.length = 0;
  for (const value of Object.values(hoisted)) {
    if (vi.isMockFunction(value)) value.mockReset();
  }
  for (const value of Object.values(hoisted.helpers)) if (vi.isMockFunction(value)) value.mockReset();
  hoisted.helpers.sessionTitle.mockImplementation((session) => session.name ?? '');
  hoisted.platformIsMac.mockReturnValue(false);
  hoisted.promptImproverMade.mockReturnValue(true);
  hoisted.sessionCanImprove.mockReturnValue(true);
  hoisted.sessionHasCommandCatalog.mockReturnValue(true);
  hoisted.loadProjects.mockResolvedValue(undefined);
  hoisted.openSession.mockResolvedValue(undefined);
  hoisted.splitSession.mockResolvedValue(null);
  hoisted.launchGroupOf.mockReturnValue({ key: 'none', label: 'None' });
  hoisted.ui.selectedProjectId = null;
  hoisted.helpers.projectForSession.mockImplementation((session: unknown) => {
    const path = unchecked<{ projectPath?: string }>(session).projectPath ?? '';
    const project = PROJECTS.find((item) => path === item.path || path.startsWith(`${item.path}/`));
    return project ? { project } : null;
  });
  hoisted.sessionMenuItems.mockImplementation((session: unknown) => [{ label: 'Split', splitItem: true }, { label: `Rename ${unchecked<DemoSession>(session).sessionId}` }, { label: 'Pin session' }]);
}

/** One of the page variables the tests' worlds read and write (accessors bound to the overview module's own `let`s). */
export function pageVariable(name: 'overviewPrefs' | 'overviewScope' | 'overviewLifecycle' | 'sessionOverviewReady'): { get(): unknown; set(value: unknown): void } {
  const found = (overviewPage.variables as Record<string, { get(): unknown; set(value: unknown): void } | undefined>)[name];
  if (!found) throw new Error(`No page variable ${name}`);
  return found;
}

/** The overview modules' own variables back to a page that was never opened (call after closing the page). */
export function resetOverviewModules(): void {
  pageVariable('overviewPrefs').set(null);
  pageVariable('overviewScope').set(null);
  pageVariable('overviewLifecycle').set(null);
  pageVariable('sessionOverviewReady').set(false);
  ovScopes.key = 'all';
  ovScopes.saved = {};
  ovScopes.projectId = null;
  ovState.page = 0;
  ovState.pages = 1;
  ovState.previousOrder = null;
  ovState.previousGroups = undefined;
  ovState.exit = null;
  ovState.covered = false;
  ovState.originalShowSession = null;
  setOverviewSearch(null);
  overviewLeftOut.clear();
  overviewSearchKept.clear();
}

/** Runs `run` with one of the project helpers missing, as a page that has not installed it. */
export function withoutHelper(name: keyof typeof hoisted.helpers, run: () => void): void {
  const helpers = hoisted.helpers as Record<string, unknown>;
  const kept = helpers[name];
  helpers[name] = undefined;
  try {
    run();
  } finally {
    helpers[name] = kept;
  }
}
