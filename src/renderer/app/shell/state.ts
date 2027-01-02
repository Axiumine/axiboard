// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app shell's state (the old app.js's), on the store bridge (window.__ax.state, plan §2.8).
//
// app.js was a classic script: its top-level const and let were reached by
// their bare names from every other classic script of index.html, and some of
// them reassigned its lets (activeTab, activeSessionId, sortedOrder...). Here:
//
// - every reassigned `let` is an ObservableValue of the bridge
//   (`stateValue(name)`), read and written as a property of `app`
//   (`app.activeTab`) by the modules that import it, and read by React
//   with useValue / useSyncExternalStore;
// - `sessionMap` is the bridge's ObservableMap;
// - the Maps and Sets app.js kept as consts are exported, the same objects for every reader;
// - the element constants are looked up at each read (el(name)):
//   the containers exist before any module looks one up.
// Nothing here is published on window; the tests' page globals are testing/page-names/app/shell/state.ts.
//
// Initial values are computed on first use, not when the islands bundle loads:
// some come from other modules' functions (loadSessionListPrefs,
// views/sidebar/session-list.ts) or from the window's mode (window-mode.ts).
import { installBridge, stateValue } from '../../state/bridge';
import { byIdInPage } from '../../views/sidebar/page-lookups';
import { loadSessionListPrefs, type SessionListPrefs } from '../../views/sidebar/session-list';
import type { Plan } from '../../views/plans/plans-list';
import type { ObservableValue } from '../../state/observable';
import type { OtherCli } from '../../../../shared/src/other-cli';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import type { PProject } from '../../views/projects/types';

type Rec = Record<string, unknown>;

/**
 * A session as the shell keeps it in sessionMap and the caches: the fields read as text or numbers, the rest pass
 * through (its folder is `inFolder`'s to read). Every view's own row is one.
 */
export interface AppSession {
  sessionId: string;
  name?: string | null;
  aiTitle?: string | null;
  summary?: string | null;
  type?: string;
  modified?: string;
  messageCount?: number;
  /** The CLI the user added that this terminal runs. */
  otherCli?: OtherCli;
  [key: string]: unknown;
}
/** A project folder as getProjects gives it (only the fields read are named). */
export type AppProject = Rec & { projectPath: string; sessions: AppSession[] };
export type AppProjectTree = { projects: PProject[] };
export interface SortedGroup {
  projectPath: string;
  itemIds: string[];
}
/** An open terminal: an openSessions entry (terminal-manager's createTerminalEntry). */
export type OpenSessionEntry = TerminalEntry;
/** What main was asked to start a new session with: its options, null for none. `started`: main had spawned it. */
export interface PendingLaunch {
  options: Rec | null;
  started?: true;
}
/**
 * A row for a session that has no transcript yet. `launch` is what it was started with, kept for as long as the
 * row has no transcript: a session that never got going (the start failed, or it ended before it wrote anything)
 * is started again as that same launch.
 */
export interface PendingSession {
  session: AppSession;
  projectPath: string;
  folder?: string;
  launch?: PendingLaunch;
  /** A raw terminal brought back from localStorage: coming alive again is no news. */
  restored?: boolean;
  /** Its process died with no transcript written. */
  exited?: boolean;
}
export interface SearchExcluded {
  query: string | null;
  sessions: Set<string>;
  projects: Set<string>;
}

/** The shell's reassigned values (the old app.js's lets), with their types. */
export interface AppLets {
  gridViewActive: boolean;
  activeSessionId: string | null;
  showArchived: boolean;
  sessionListPrefs: SessionListPrefs;
  cachedProjects: AppProject[];
  cachedAllProjects: AppProject[];
  cachedProjectTree: AppProjectTree;
  cachedProjectTreeAll: AppProjectTree;
  activePtyIds: Set<string>;
  sortedOrder: SortedGroup[];
  activeTab: string;
  cachedPlans: Plan[];
  visibleSessionCount: number;
  sessionMaxAgeDays: number;
  hideSidebarMessageCount: boolean;
  searchMatchIds: Set<string> | null;
  searchMatchProjectPaths: Set<string> | null;
  windowOnScreen: boolean;
  remoteViewing: Set<string>;
  searchTitlesOnly: boolean;
  projectsChangedWhileAway: boolean;
  projectsChangedReason: string;
  sessionMemoryById: Map<string, number>;
}

// ---- Keys and constants (same values as the old app.js) ----

export const ACTIVE_SESSION_KEY = 'activeSessionId';
export const REMEMBERED_TABS: readonly string[] = ['sessions', 'projects', 'agents'];
export const LAST_TAB_KEY = 'lastTab';
export const SESSION_NOTICES_KEY = 'sessionNotices';
export const POLL_FAST_MS = 3000;
export const POLL_IDLE_MS = 30000;
export const SIDEBAR_MIN_WIDTH = 344;
export const RESOURCE_STATUS_MS = 15000;

// ---- The window's mode ----

export { projectWindow, sessionWindow, setProjectWindowInfo, setSessionWindowInfo } from './window-mode';
import { projectWindow, sessionWindow } from './window-mode';
import { keysOf } from '../../../common/unknown-values';

// ---- Lets ----

function initialActiveSession(): string | null {
  if (projectWindow() || sessionWindow()) return null;
  return sessionStorage.getItem(ACTIVE_SESSION_KEY) || localStorage.getItem(ACTIVE_SESSION_KEY) || null;
}

function initialSessionListPrefs(): SessionListPrefs {
  return loadSessionListPrefs(localStorage);
}

const INITIAL: { [K in keyof AppLets]: () => AppLets[K] } = {
  gridViewActive: () => false,
  activeSessionId: initialActiveSession,
  showArchived: () => false,
  sessionListPrefs: initialSessionListPrefs,
  cachedProjects: () => [],
  cachedAllProjects: () => [],
  cachedProjectTree: () => ({ projects: [] }),
  cachedProjectTreeAll: () => ({ projects: [] }),
  activePtyIds: () => new Set(),
  sortedOrder: () => [],
  activeTab: () => 'sessions',
  cachedPlans: () => [],
  visibleSessionCount: () => 10,
  sessionMaxAgeDays: () => 3,
  hideSidebarMessageCount: () => false,
  searchMatchIds: () => null,
  searchMatchProjectPaths: () => null,
  windowOnScreen: () => true,
  remoteViewing: () => new Set(),
  searchTitlesOnly: () => false,
  projectsChangedWhileAway: () => false,
  projectsChangedReason: () => 'sessions',
  sessionMemoryById: () => new Map(),
};

type Boxes = { [K in keyof AppLets]: ObservableValue<AppLets[K]> };
const boxes: Partial<Boxes> = {};

function box<K extends keyof AppLets>(name: K, first?: { value: AppLets[K] }): ObservableValue<AppLets[K]> {
  const made = boxes[name];
  if (made) return made;
  const value = stateValue<AppLets[K]>(name, first ? first.value : INITIAL[name]());
  // (A write through a generic key: the compiler cannot tell which entry's type it is.)
  Reflect.set(boxes, name, value);
  return value;
}

/** The ObservableValue behind one of the `app` values (for useValue in React). */
export function appValue<K extends keyof AppLets>(name: K): ObservableValue<AppLets[K]> {
  return box(name);
}

/** The object `app` is: every member of AppLets is defined on it right after. */
function blankApp(): AppLets;
function blankApp(): object {
  return {};
}

/** The shell's values (the old app.js's lets), read and written as properties: `app.activeTab = 'plans'`. */
export const app = blankApp();
for (const name of keysOf(INITIAL)) {
  Object.defineProperty(app, name, {
    get: () => box(name).get(),
    set: (v: never) => {
      if (boxes[name]) box(name).set(v);
      else box(name, { value: v });
    },
    enumerable: true,
  });
}

// ---- Consts: the same objects for every reader ----

export const openSessions = new Map<string, OpenSessionEntry>();
export const pendingSessions = new Map<string, PendingSession>();
export const searchExcluded: SearchExcluded = { query: null, sessions: new Set(), projects: new Set() };
export const attentionSessions = new Set<string>();
export const responseReadySessions = new Set<string>();
export const sessionBusyState = new Map<string, boolean>();
export const sessionSubagentState = new Map<string, boolean>();
export const sessionEventTimes = new Map<string, number>();
export const ideLostSessions = new Set<string>();

/** The bridge keeps records; every row the app sets there is a session. */
function sessionRows(map: object): Map<string, AppSession>;
function sessionRows(map: object): object {
  return map;
}

/** The bridge's sessionMap (shared session objects for every cache, as in the old app.js). */
export function sessionMap(): Map<string, AppSession> {
  return sessionRows(installBridge().state.sessionMap);
}

/** `session`, as the row of a folder it is: main's rows and the launches here all carry their `projectPath`. */
export function inFolder(session: AppSession): AppSession & { projectPath: string };
export function inFolder(session: AppSession): AppSession {
  return session;
}

// ---- Elements the old app.js held as constants (name → id) ----

export const ELEMENT_IDS = {
  statusBarInfo: 'status-bar-info',
  statusBarActivity: 'status-bar-activity',
  terminalsEl: 'terminals',
  sidebarContent: 'sidebar-content',
  plansContent: 'plans-content',
  placeholder: 'placeholder',
  archiveToggle: 'archive-toggle',
  searchInput: 'search-input',
  terminalHeader: 'terminal-header',
  terminalHeaderName: 'terminal-header-name',
  terminalHeaderId: 'terminal-header-id',
  terminalHeaderStatus: 'terminal-header-status',
  terminalHeaderShell: 'terminal-header-shell',
  terminalStopBtn: 'terminal-stop-btn',
  planViewer: 'plan-viewer',
  loadingStatus: 'loading-status',
  sessionFilters: 'session-filters',
  searchBar: 'search-bar',
  memoryContent: 'memory-content',
  filesFilters: 'files-filters',
  plansFilters: 'plans-filters',
  statsViewer: 'stats-viewer',
  statsViewerBody: 'stats-viewer-body',
  memoryViewer: 'memory-viewer',
  agentsContent: 'agents-content',
  agentViewer: 'agent-viewer',
  agentViewerBody: 'agent-viewer-body',
  terminalArea: 'terminal-area',
  settingsViewer: 'settings-viewer',
  processViewer: 'process-viewer',
  globalSettingsBtn: 'global-settings-btn',
  projectsContent: 'projects-content',
  donateBar: 'donate-bar',
  resortBtn: 'resort-btn',
  jsonlViewer: 'jsonl-viewer',
  jsonlViewerTitle: 'jsonl-viewer-title',
  jsonlViewerSessionId: 'jsonl-viewer-session-id',
  jsonlViewerBody: 'jsonl-viewer-body',
  gridViewer: 'grid-viewer',
  gridViewerCount: 'grid-viewer-count',
  sessionStatusSelect: 'session-status-select',
  sessionPinnedSelect: 'session-pinned-select',
  sessionOrderSelect: 'session-order-select',
  groupFoldersToggle: 'group-folders-toggle',
  taskManagerTab: 'task-manager-tab',
  searchClear: 'search-clear',
  searchTitlesToggle: 'search-titles-toggle',
  terminalHeaderPtyTitle: 'terminal-header-pty-title',
  statusBarResources: 'status-bar-resources',
  statusBarUpdater: 'status-bar-updater',
  quotaGaugeEl: 'status-bar-quota',
} as const;

export type ElementName = keyof typeof ELEMENT_IDS;

/** An element the page's containers hold from the start (Containers.tsx), by id. */
export function pageElement(id: string): HTMLElement;
export function pageElement(id: string): HTMLElement | null {
  return byIdInPage(id);
}

/** One of the shell's elements (the old app.js's constants), looked up now: a field or a list as what it is. */
export function el(name: 'searchInput' | 'groupFoldersToggle'): HTMLInputElement;
export function el(name: 'sessionStatusSelect' | 'sessionPinnedSelect' | 'sessionOrderSelect'): HTMLSelectElement;
export function el(name: ElementName): HTMLElement;
export function el(name: ElementName): HTMLElement | null {
  return byIdInPage(ELEMENT_IDS[name]);
}
