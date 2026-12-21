// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/// <reference lib="dom" />
// Types of the golden test pages of the Overview (overview-page.js, dock-scenarios.js, panel-page.js) and of the
// scenarios that drive them, shared with the pages of R19, R21 and R22b. Declarations only: import('./types').X.

/** What a lookup of a list of elements gives: a NodeList, as far as the scenarios use one. */
export interface PageList extends Iterable<PageElement> {
  readonly length: number;
  forEach(callback: (element: PageElement, index: number) => void): void;
  [index: number]: PageElement;
}

/**
 * The lookups of a test page. They are typed non-null: the scenarios look up what their page has, and an element
 * that is missing throws where it is used, as it did before these types.
 */
export interface PageQueries {
  querySelector(selector: string): PageElement;
  querySelectorAll(selector: string): PageList;
}

/** An element of a test page: an HTML element with the members of the controls the scenarios fill. */
export type PageElement = PageQueries & {
  closest(selector: string): PageElement;
  cloneNode(deep?: boolean): PageElement;
  value: string;
  checked: boolean;
  dataset: Record<string, string>;
  parentNode: PageElement | null;
  parentElement: PageElement | null;
  firstElementChild: PageElement;
  lastElementChild: PageElement;
} & HTMLElement;

/** A test page's document. */
export type PageDocument = PageQueries & {
  getElementById(id: string): PageElement;
  createElement(tag: string): PageElement;
  body: PageElement;
  activeElement: PageElement;
} & Document;

/** One recorded window.api call (testing/golden/fake-api.js). */
export interface ApiCall {
  method: string;
  args: unknown[];
}

/** A ResizeObserver or IntersectionObserver of the page (testing/golden/env.js). */
export interface PageObserver {
  type: string;
  observer: { callback: (entries: unknown[], observer?: unknown) => void };
}

/** The jsdom env of a page (testing/golden/env.js), as far as the scenarios use it. */
export interface PageEnv<W> {
  window: W;
  document: PageDocument;
  run<R>(fn: (win: W) => R): Promise<Awaited<R>>;
  tick(ms: number): Promise<void>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  settle(rounds?: number): Promise<void>;
  close(): void;
  eval(code: 'ovState'): OvState;
  eval(code: 'ovDock'): OvDock;
  eval(code: 'overviewSearch'): OverviewSearch | null;
  eval(code: string): unknown;
  click(selector: string | Element): Promise<PageElement>;
  input(selector: string | Element, value: string): Promise<PageElement>;
  change(selector: string | Element, value?: string): Promise<PageElement>;
  keydown(selector: string | Element, key: string, init?: KeyboardEventInit): Promise<PageElement>;
  dispatch(selector: string | Element, type: string, init?: MouseEventInit & KeyboardEventInit, ctor?: string): Promise<PageElement>;
  html(selector?: string): string;
  snapshot(selector?: string): { html: string; calls: ApiCall[] };
  fake: { calls: ApiCall[]; take(): ApiCall[]; emit(method: string, ...args: unknown[]): number };
  localStorage: Storage & { dump(): Record<string, string> };
  observers: PageObserver[];
  errors: Error[];
  dom: { getInternalVMContext(): import('node:vm').Context };
}

// ---- the app's data, as far as the pages make it ----

export interface PageSession {
  sessionId: string;
  name?: string;
  projectPath: string;
  runtime?: string;
  type?: string;
  modified: string | number;
  starred?: boolean;
  messageCount?: number;
  commands?: boolean;
  improve?: boolean;
  archived?: boolean;
}

export interface PageTerminal {
  focus(): void;
  scrollToBottom?(): unknown;
}

/** An openSessions entry, as createTerminalEntry leaves it. */
export interface PageEntry {
  session: PageSession;
  element: PageElement;
  closed: boolean;
  terminal: PageTerminal;
}

export interface PageProject {
  id: string;
  name: string;
  path: string;
  starred?: boolean;
  snoozed?: boolean;
}

export interface PageTree {
  projects: PageProject[];
}

export interface PageFolder {
  projectPath: string;
  folder?: string;
  sessions: (Pick<PageSession, 'sessionId' | 'modified'> & Partial<PageSession>)[];
}

/** An item of a context menu. */
export interface MenuItem {
  label: string;
  sep?: boolean;
  head?: string;
  icon?: string;
  splitItem?: boolean;
  submenu?: MenuItem[];
  onClick(): unknown;
}

export interface MenuAt {
  anchor?: PageElement;
  x?: number;
  y?: number;
}

export interface Place {
  kind: string;
  path?: string;
  id?: string;
}

export interface OverviewFilters {
  status?: string;
  pinned?: string;
  period?: string;
  clis?: string[];
  place?: Place | null;
}

export interface OverviewSavedPrefs {
  version?: number;
  filters?: OverviewFilters;
  sort?: { by?: string; dir?: string };
  group?: { by?: string; display?: string; axis?: string; fit?: boolean; collapsed?: string[] };
  layout?: { mode?: string; cols?: number; rows?: number; cardWidth?: number; cardHeight?: number };
  search?: { inMessages?: boolean; which?: string; n?: number };
  includeClosed?: boolean;
  showArchived?: boolean;
  dock?: unknown;
}

export interface OverviewScope {
  projectId: string;
}

export interface OverviewSearch {
  query: string;
  ids: Set<string>;
}

export interface OverviewResults {
  total: number;
  runningIds: string[];
}

/** A group of the drawn layout: its key, and its cards (a closed one holds back older sessions). */
export interface OvShownGroup {
  group: { key: string };
  collapsed: boolean;
  cards: { id?: string; count?: number }[];
}

/** session-overview.js's ovState, as far as the pages read it. */
export interface OvState {
  root: PageElement | null;
  cardsEl: PageElement;
  page: number;
  pages: number;
  pageOf: Map<string, number>;
  order: string[];
  maximized: PageEntry | null;
  adopted: Set<string>;
  newIds: Set<string>;
  bornHere: WeakSet<PageEntry>;
  covered: boolean;
  exit: { id: string; shown: boolean } | null;
  results: OverviewResults | null;
  cards: Map<PageEntry, PageElement>;
  groupEls: Map<string, PageElement>;
  layout: { grouped: boolean; carousels: boolean; paged: boolean; shown: OvShownGroup[] } | null;
  timer: unknown;
  frame: number;
  terminalsObserver: unknown;
  cardsObserver: unknown;
  resizeObserver: unknown;
}

/** session-overview-dock.js's ovDock, as far as the pages read it. */
export interface OvDock {
  mount: unknown;
  tree: unknown;
  zoomedId: string | null;
  panes: Map<string, unknown>;
  cardsLeaf: PageElement;
  observer: unknown;
  timer: unknown;
}

/**
 * A map of the app's records. A lookup is typed non-null, as the lookups of the page are: the scenarios look up
 * what they put there.
 */
export type PageMap<V> = { get(key: string): V } & Map<string, V>;

/** The state a scenario puts a session in. */
export type SessionState = 'running' | 'busy' | 'attention' | 'ready' | 'stopped' | 'closed';

export interface LaunchOptions {
  runtime?: string;
  model?: string;
}

/** A project (or a folder) a new session starts in. */
export interface LaunchPlace {
  projectPath: string;
}

/**
 * The window of the Overview's test pages: the globals their scripts declare and their stand-ins give.
 * Each page has the ones its own scripts and stand-ins put there.
 */
export interface OverviewWindow {
  eval(code: 'ovState'): OvState;
  eval(code: 'ovDock'): OvDock;
  eval(code: 'overviewSearch'): OverviewSearch | null;
  eval(code: string): unknown;
  document: PageDocument;
  Map: MapConstructor;
  Set: SetConstructor;
  Event: typeof Event;
  MouseEvent: typeof MouseEvent;
  KeyboardEvent: typeof KeyboardEvent;
  FocusEvent: typeof FocusEvent;
  HTMLElement: typeof HTMLElement;
  CSS: { escape(text: string): string };
  getComputedStyle(element: PageElement, ...rest: (string | null)[]): Partial<CSSStyleDeclaration>;
  innerWidth: number;
  api?: unknown;

  // ---- what the page's stand-ins and the scenarios keep ----
  __openTerminal(id: string, session: PageSession, closed?: boolean): PageEntry;
  __setState(id: string, state: SessionState): void;
  __makeSession(index: number, more?: Partial<PageSession>): PageSession;
  __syncFolders(): void;
  lastMenu: MenuItem[];
  lastAddOptions: { onAdded(path: string): void };
  confirmAnswer: boolean;

  // ---- app state ----
  sessionMap: PageMap<PageSession>;
  /** The panel's page keeps only the session of an entry. */
  openSessions: PageMap<PageEntry> & { set(id: string, entry: { session: PageSession } | null): unknown };
  activePtyIds: Set<string>;
  attentionSessions: Set<string>;
  responseReadySessions: Set<string>;
  sessionBusyState: Map<string, boolean>;
  pendingSessions: Map<string, unknown>;
  ideLostSessions: Set<string>;
  cachedProjects: PageFolder[] | undefined;
  cachedAllProjects: PageFolder[];
  cachedProjectTree: PageTree | undefined;
  cachedProjectTreeAll: PageTree;
  visibleSessionCount: number;
  sessionMaxAgeDays: number;
  activeSessionId: string | null;
  activeTab: string;
  projectsChangedWhileAway: boolean;
  gridViewActive: boolean;
  gridCards: Map<string, unknown>;
  isMac: boolean;
  filePanelState: Map<string, unknown>;
  currentPanelSessionId: string | null;
  commandPalette: unknown;
  projectsUi: { selectedProjectId: string | null; remembered: Map<string, string> };
  PROJECT_WINDOW: boolean | { projectId: string };
  SESSION_WINDOW: boolean;
  LAUNCH_CLIS: string[];
  PICONS: Record<string, (size?: number) => string>;
  terminalGpu: { touch(id: string): unknown };

  // ---- the page's elements ----
  terminalsEl: PageElement;
  terminalArea: PageElement;
  terminalHeader: PageElement;
  placeholder: PageElement;
  jsonlViewer: PageElement;
  sessionFilters: PageElement;
  searchBar: PageElement;
  sidebarContent: PageElement;

  // ---- what app.js and its neighbours give the page ----
  sessionEventTime(session: PageSession): number;
  isSessionRunning(id: string): boolean;
  formatDate(date: Date): string;
  cleanDisplayName(name: string): string;
  sessionTitle(session: PageSession): string;
  escapeHtml(text: string): string;
  escapeAttr(text: string): string;
  isTextEditingTarget(element: PageElement | null): boolean;
  projectForSession(session: PageSession): { project: Pick<PageProject, 'id' | 'name'> } | null;
  projectRootLabel(): string | null;
  currentLaunchIndex(): unknown;
  launchChip(): unknown;
  launchGroupOf(): { key: string; label: string };
  harnessLabel(id: string): string;
  projectListGroups(list: PageProject[], options: { isSnoozed(project: PageProject): boolean }): Record<'starred' | 'active' | 'snoozed', PageProject[]>;
  isProjectSnoozed(project: PageProject): boolean;
  projectSortTime(): number;
  encodeProjectPath(path: string): string;
  findTreeProject(id: string): PageProject | null;
  newSessionItems(project: PageProject): { label: string }[];
  sessionMenuItems(session: PageSession): Partial<MenuItem>[];
  sessionWindowMenuItems(session: PageSession): Partial<MenuItem>[];
  showContextMenu(items: MenuItem[], at: MenuAt): void;
  showAddProjectDialog(options: { onAdded(path: string): void }): unknown;
  showNewSessionPopover(folder: LaunchPlace, anchor?: PageElement | null): unknown;
  confirmStopWork(project: unknown, running: { sessions: PageSession[]; busy: PageSession[] }, options: { where: string }): Promise<boolean>;
  stopRunningWork(running: { sessions: PageSession[] }): Promise<void>;
  restoreTerminalArea(): unknown;
  refreshSidebar(): unknown;
  hideAllViewers(): unknown;
  updateRunningIndicators(): unknown;
  setActiveSession(id: string): unknown;
  clearNotifications(id: string): unknown;
  confirmAndStopSession(id: string): unknown;
  popOutSession(id: string): unknown;
  showSessionWindow(id: string): unknown;
  fitAndScroll(entry: PageEntry): unknown;
  safeFit(entry: PageEntry): unknown;
  isAtBottom(): boolean;
  showTerminalHeader(session: PageSession): unknown;
  sessionHasCommandCatalog(session: PageSession): boolean;
  sessionCanImprove(session: PageSession): boolean;
  openCommandPalette(): unknown;
  closeCommandPalette(): unknown;
  openPromptImprover(): unknown;
  toggleProjectBrowser(): unknown;
  toggleGridView(): unknown;
  loadProjects(): Promise<void>;
  refreshSessionsBar(): unknown;
  leaveTaskLogView(): unknown;
  activeTaskView?: unknown;
  openCtxMenu: unknown;
  openSession(session: PageSession): Promise<void>;
  showSession(id: string | null): unknown;
  resolveDefaultSessionOptions(): Promise<LaunchOptions>;
  launchNewSession(project: LaunchPlace, options: LaunchOptions): Promise<string>;
  launchTerminalSession(project: LaunchPlace): Promise<string>;
  rememberProjectSession(projectId: string, id: string): unknown;
  saveProjectsUi(): unknown;
  showProjectHome(): unknown;
  leaveProjectCards(projectId: string, id: string): unknown;

  // ---- the Overview and its parts ----
  openSessionOverview(scope?: OverviewScope): void;
  closeSessionOverview(reason?: string): void;
  toggleSessionOverview(): void;
  reopenCoveredOverview(): void;
  refreshSessionOverview(options?: { resort?: boolean }): void;
  isSessionOverviewOpen(): boolean;
  sessionOverviewUnavailable(): boolean;
  overviewOwnsSessionsTab(): boolean;
  onAppRestored(): void;
  overviewAdopt(id: string): void;
  openSessionNormally(id: string | null): void;
  layoutSessionOverview(): void;
  turnOverviewPage(step: number): void;
  selectOverviewCard(id: string, options?: { focusTerminal?: boolean }): void;
  overviewFocus(id: string): void;
  toggleOverviewMaximize(id: string): void;
  overviewMaximizedId(): string | null;
  toggleOverviewGroup(key: string): void;
  setOverviewScope(scope: OverviewScope | null): void;
  overviewProjectScope(): OverviewScope | null;
  overviewPrefsKey(): string;
  ensureOverviewPrefs(): OverviewSavedPrefs;
  overviewAppliedPrefs(): OverviewSavedPrefs & { filters: OverviewFilters };
  setOverviewPrefs(patch: OverviewSavedPrefs): void;
  mergeOverviewPrefs(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown>;
  overviewFiltersActive(prefs: OverviewSavedPrefs): boolean;
  overviewSessions(): PageSession[];
  overviewLastResults(): OverviewResults | null;
  overviewCardMenuItems(session: Partial<PageSession> | null | undefined): MenuItem[];
  overviewFolderOf(session: LaunchPlace): string;
  overviewFolderLabel(path: string): string;
  overviewProjectOf(session: PageSession | undefined): unknown;
  overviewLeaveOutItems(ids: (string | null)[] | undefined): MenuItem[];
  setOverviewSearch(search: OverviewSearch | null): void;
  runOverviewSearch(query: string): Promise<unknown>;
  keepInOverviewSearch(id: string): void;
  leaveOutOfOverviewSearch(ids: string[]): void;
  refreshOverviewResults(): void;
  stopOverviewResults(): void;
  showOverviewTab(): void;
  refreshOverviewTab(options?: { resort?: boolean }): void;
  refreshOverviewPanel(): void;
  renderOverviewPanel(): void;
  showOverviewPanelIn(element: PageElement | null): void;
  hideOverviewPanelIn(element: PageElement): void;
  overviewPanelHost(): PageElement | null;
  overviewPanelShown(): boolean;
  showOverviewNewSessionPopover(folder: LaunchPlace, anchor: PageElement | null): void;
  dockInOverview(id: string, side?: string): unknown;
  undockFromOverview(id: string): unknown;
  placeInOverviewDock(id: string, side?: string): (opened?: string) => void;
  isOverviewDocked(id?: string): boolean;
  overviewDock(): unknown;
  toggleOverviewDockZoom(id: string): void;
  overviewDockZoomedId(): string | null;
  overviewDockPaneOf(id: string): PageElement | null;
  overviewDockValue(): unknown;
  overviewDockMenuItems(session: PageSession | null): MenuItem[];
  overviewSplitMenuItems(session: Partial<PageSession> | null | undefined): MenuItem[];
  saveOverviewDock(dock: unknown): void;
  saveOverviewDockRatio(path: string[], ratio: number): void;
  rekeyOverviewDock(from: string, to: string): void;
  drawOverviewDock(): void;
  paintOverviewDock(): void;
  paintOverviewDockPanes(): void;
  unmountOverviewDock(): void;
}
