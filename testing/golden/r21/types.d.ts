// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/// <reference lib="dom" />
// Types of the golden pages of R21: the sidebar's window (window-page.js and the window, drop and tips
// scenarios) and the Sessions tab's list (sessions-page.js and its scenarios). Declarations only.
import type { MenuAt, MenuItem, PageDocument, PageElement, PageEnv, PageList } from '../r18a/types';

/** The env of an R21 page: the shared one, with what these pages read besides. */
export type SidebarEnv<W> = PageEnv<W>;

/** A recorder of a stand-in: it logs its call, then runs `fn`. */
export type Recorder = <A extends unknown[]>(name: string, fn?: (...args: A) => unknown) => (...args: A) => unknown;

/** What a stand-in logs of an argument that is an object. */
export interface Logged {
  nodeType?: number;
  nodeName?: string;
  localName?: string;
  id?: string;
  className?: unknown;
  sessionId?: unknown;
  projectPath?: unknown;
  sessions?: unknown;
}

// ---- the sidebar's window ----

export type Where = 'main' | 'child';
export type EventKind = 'Event' | 'MouseEvent' | 'KeyboardEvent' | 'FocusEvent';
export type EventFields = MouseEventInit & KeyboardEventInit & FocusEventInit;
/** The members of an event that is fired, and which event it is. */
export type FireInit = EventFields & { kind?: EventKind };
export type InputKind = 'pointerdown' | 'keydown' | 'contextmenu';

/** A file as a drop gives it to getPathForFile (`boom`: asking for its path throws). */
export interface DroppedFile {
  path?: string;
  boom?: boolean;
}

/** A document of the sidebar page, in either window. */
export type SidebarDocument = { documentElement: PageElement; createElement(tag: 'link'): PageElement & HTMLLinkElement } & PageDocument;

/** A window of the sidebar page: the main one, or the sidebar's own. */
export interface SidebarWindow extends EventTarget {
  document: SidebarDocument;
  closed: boolean;
  innerWidth: number;
  Event: typeof Event;
  MouseEvent: typeof MouseEvent;
  KeyboardEvent: typeof KeyboardEvent;
  FocusEvent: typeof FocusEvent;
  Element: typeof Element;
  Node: typeof Node;
  HTMLElement: typeof HTMLElement;
  MutationObserver: new (callback: (changes: { addedNodes: PageList }[]) => void) => { observe(target: Node, options: MutationObserverInit): void };
  eval(code: unknown): unknown;
  close(): void;
}

export type OpenerName = 'openSession' | 'launchNewSession' | 'launchTerminalSession' | 'forkSession' | 'selectProject' | 'openPlan' | 'openFileHere' | 'showJsonlViewer' | 'openSettingsViewer' | 'openProcessViewer' | 'showStatsPage';

export type OverlayKind = 'menu' | 'dialog';

/** What the page's modules reach the sidebar's window with (window.__pageWindows, window-converted.js). */
export interface PageWindows {
  listenOnBothWindows(target: 'window' | 'document', type: string, listener: (event: Event) => void, options: AddEventListenerOptions): () => void;
  overlayKindOf(node: Element): OverlayKind | null;
  placeOverlay(node: Element, kind?: OverlayKind | null): Element;
  appendToPageBody(node: Node): Node;
  byIdInPage(id: string): PageElement | null;
  queryInPage(selector: string): PageElement | null;
  queryAllInPage(selector: string): PageElement[];
  containsInPage(node: Node | null): boolean;
  activeElementInPage(): PageElement | null;
  confirmOnTarget(message: string): boolean;
  alertOnTarget(message: string): void;
}

/** The main window: the page's globals the stand-ins give it, the openers among them. */
export interface MainWindow extends SidebarWindow, Record<OpenerName, (...args: unknown[]) => unknown> {
  open(url?: string, target?: string): SidebarWindow | null;
  __loadConverted(): void;
  __pageWindows: PageWindows;
}

export interface WindowState {
  resizes: number;
  pinRefused: boolean;
  onTop: boolean;
  styles: 'load' | 'error' | 'never';
  popupBlocked: boolean;
  /** What tips-scenarios.js answers :focus-visible with. */
  flags: { focusVisible: boolean };
}

/** What a step takes besides the label. */
export interface SnapMore {
  html?: 'full' | 'none';
  parts?: string[];
  extra?: Record<string, unknown>;
}

/** One step of a window scenario. */
export interface WindowStep {
  step: string;
  mainHtml?: string;
  childHtml?: string;
  mainBody?: string[];
  childBody?: string[];
  sidebarIn?: Where | null;
  child?: { title: string; doctype: string | null; compatMode: string; closed: boolean };
  parts?: Record<string, { in: Where; html: string } | null>;
  storage?: string | null;
  calls?: unknown[];
  resizes?: number;
  log?: unknown[];
  dialogs?: unknown[];
  opens?: unknown[];
  heard?: unknown[];
}

export interface DragInit {
  clientY?: number;
  types?: string[];
  files?: DroppedFile[];
}

export type FireTarget = 'window' | 'document' | 'body' | Element;

/** The sidebar's window page and its drivers (window-page.js). */
export interface WindowPage {
  env: SidebarEnv<MainWindow>;
  w: MainWindow;
  log: string[];
  heard: string[];
  children: SidebarWindow[];
  state: WindowState;
  whereOf(target: (EventTarget & { nodeType?: number; ownerDocument?: Document | null }) | null): Where | 'other' | null;
  el(selector: string): PageElement;
  /** The sidebar's window; none before the first detach. */
  child(): SidebarWindow;
  click(target: string | Element): Promise<unknown>;
  run<R>(fn: (w: MainWindow) => R): Promise<R>;
  tick(ms: number): Promise<void>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  detach(): Promise<unknown>;
  redock(): Promise<unknown>;
  userClosesChild(): Promise<void>;
  fire(where: Where, target: FireTarget, type: string, init?: FireInit): Promise<Event>;
  drag(where: Where, target: FireTarget, type: string, init?: DragInit): Promise<{ prevented: boolean; dropEffect: string }>;
  press(where: Where, type?: InputKind): Promise<Event>;
  listen(label: string, target: 'window' | 'document', type: string, options?: boolean | AddEventListenerOptions): Promise<void>;
  unlisten(label: string): Promise<void>;
  where(selector: string): Where | null;
  stubRect(element: Element, rect: Partial<Record<'left' | 'top' | 'width' | 'height', number>>): void;
  stubFocusVisible(element: Element, visible: () => boolean): void;
  outline(doc: Document): string[];
  snap(label: string, more?: SnapMore): WindowStep;
}

/** Takes a step of a window scenario. */
export type AddStep = (label: string, more?: SnapMore) => void;

// ---- the Sessions tab's list ----

export interface SidebarSession {
  sessionId: string;
  name: string;
  projectPath: string;
  runtime: string;
  modified: string;
  messageCount: number;
  aiTitle?: string;
  summary?: string;
  type?: string;
  slug?: string;
  archived?: number;
  starred?: number;
  starTint?: number | null;
  scheduleId?: string;
}

export interface SidebarFolder {
  projectPath: string;
  sessions: SidebarSession[];
}

export interface Schedule {
  id: string;
  enabled: boolean;
}

export interface TaskBadge {
  running?: number;
  error?: string;
  hasFile?: boolean;
}

/** A Map of the page whose lookups are typed present, as the elements' are: a missing one throws where it is used. */
export type PageMap<V> = { get(key: string): V } & Map<string, V>;

export interface ListPrefs {
  status: string;
  pinned: string;
  order: string;
  groupByFolders: boolean;
}

type Stub = (...args: unknown[]) => unknown;

/** The window of the Sessions tab's page. */
export interface SessionsWindow {
  eval(code: 'typeof sidebarSearchShown === "undefined" ? null : sidebarSearchShown'): SidebarSession[];
  eval(code: unknown): unknown;
  document: PageDocument;
  Map: new <V>() => PageMap<V>;
  Set: SetConstructor;
  Element: typeof Element;
  CSS: { escape(text: string): string };
  sessionStorage: Storage;

  // ---- state of app.js ----
  sidebarContent: PageElement;
  openSessions: PageMap<{ terminal: { focus(): unknown }; element: PageElement }>;
  activeSessionId: string | null;
  activePtyIds: Set<string>;
  pendingSessions: PageMap<{ exited: boolean }>;
  sessionMap: PageMap<SidebarSession>;
  sortedOrder: unknown[];
  searchMatchIds: Set<string> | null;
  searchMatchProjectPaths: Set<string> | null;
  searchExcluded: { query: string | null; sessions: Set<string>; projects: Set<string> };
  sessionListPrefs: ListPrefs;
  visibleSessionCount: number;
  sessionMaxAgeDays: number;
  attentionSessions: Set<string>;
  responseReadySessions: Set<string>;
  sessionBusyState: PageMap<boolean>;
  sessionSubagentState: PageMap<boolean>;
  cachedProjects: SidebarFolder[];
  cachedAllProjects: SidebarFolder[];
  showArchived: boolean;
  activeTab: string;

  // ---- what app.js, the dialogs, the schedules and the tasks give the sidebar (stand-ins) ----
  __setState(id: string, state: string | null): void;
  __openTerminal(id: string): void;
  getExpandedSlugs(): Set<string>;
  saveExpandedSlugs(): void;
  refreshSidebar(options?: { resort?: boolean; reason?: string }): void;
  leaveOutOfSearch(ids: { sessionId?: string }): unknown;
  markUnread(id: string): unknown;
  clearUnread(id: string): unknown;
  loadProjects: Stub;
  pollActiveSessions: Stub;
  forgetTerminalHistory: Stub;
  sessionMemoryElement(id: string): PageElement;
  paintSessionMemory(element: PageElement): void;
  selectSession: Stub;
  confirmAndStopSession: Stub;
  showNewSessionPopover: Stub;
  openSettingsViewer: Stub;
  showResumeSessionDialog: Stub;
  showJsonlViewer: Stub;
  showMovePopover: Stub;
  forkSession: Stub;
  showTaskPopover: Stub;
  showFolderScheduleMenu: Stub;
  dismissSession: Stub;
  showContextMenu(items: MenuItem[], at: MenuAt): void;
  isDismissibleSession(id: string): boolean;
  currentLaunchIndex(): { index: boolean };
  launchChipHtml(session: SidebarSession): string;
  sessionActivity(session: SidebarSession): string;
  trackTagHtml(project: unknown, track: { name: string }): string;
  launchMenuItems(session: SidebarSession): { label: string; onClick(): unknown }[];
  scheduleChipHtml(session: SidebarSession, options?: { compact?: boolean }): string;
  projectRootLabel(path: string): string | null;
  projectFolderMode(path: string): string | null;
  projectForSession(session: SidebarSession): { project: { name: string } } | null;
  schedulesForFolder(path: string): Schedule[];
  decorateScheduleButton(button: PageElement, schedules: Schedule[]): void;
  createProjectTaskButton(project: { projectPath: string }, worktree?: boolean): PageElement;

  // ---- the sidebar under test ----
  filterFoldersForSearch(folders: SidebarFolder[], options: { matchIds: Set<string>; projectPaths: Set<string> | null; excluded: Set<string> }): SidebarFolder[];
  renderProjects(folders: SidebarFolder[], resort: boolean): void;
  isSessionRunning(id: string): boolean;
  starIconSvg(filled: boolean, size?: number): string;
  sessionStarColor(session: Partial<SidebarSession> | null): unknown;
  archiveFolderSessions(path: string, sessions?: { sessionId: string; archived: number }[]): Promise<unknown>;
  hideWorktree(path: string): unknown;
  slugId(slug: string): string;
  folderId(path: string): string;
}

/** The Sessions tab's page and its drivers (sessions-page.js). */
export type SessionsPage = Awaited<ReturnType<typeof import('./sessions-page').loadSessionsPage>>;
