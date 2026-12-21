// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The R20b project page (project-page.js) and what its scenarios read of it: the project tree, the plan, and the
// page's window with the globals views/project-page publishes and the stand-ins project-page.js puts there.
import type { DomWindow, LegacyEnv, StandInObserver } from './env';

export type { Golden } from './env';

export type SessionState = 'running' | 'busy' | 'attention' | 'ready' | 'stopped';

export type Session = {
  sessionId: string;
  name?: string;
  projectId?: string;
  projectPath?: string;
  trackId?: string | null;
  runtime?: string;
  modified?: string;
  messageCount?: number;
  archived?: number;
};

export type Track = { id: string; name: string; cwd: string | null; cli: string | null; status: string; sessions: Session[] };

export type Folder = { path: string; mode: string; branch?: string; sourcePath?: string };

export type Project = {
  id: string;
  name: string;
  slug: string;
  root: string;
  status: string;
  hasNote: boolean;
  sharedBranch: boolean;
  branchName: string;
  defaultCwd: string | null;
  icon: string | null;
  iconUrl: string | null;
  folders: Folder[];
  tracks: Track[];
  sessions: Session[];
  addedFiles: unknown[];
  addedFilesPath: string;
  snoozedUntil?: string;
};

export type PlanItem = { id?: string; line: number; text: string; done: boolean };
export type PlanPhase = { id?: string; line: number; title: string; done: boolean; ticked: number; items: PlanItem[] };
export type Plan = { phases: PlanPhase[]; done: number; total: number; next: { id?: string; line: number; title?: string } | null };
export type PlanLink = { file: string; itemText: string; sessionId: string; kind: string; at: string };

/** get-project-plan's answer. */
export type PlanData = {
  ok: boolean;
  plan: Plan;
  todos: PlanItem[];
  links: PlanLink[];
  trackerPath: string;
  planPath: string;
  todosPath: string;
  hasPlan: boolean;
  store?: 'db' | 'files';
  migrationError?: string | null;
  backupDir?: string | null;
};

/** A change of apply-plan-ops, the fields the fake plan reads. */
export type PlanOp = { op: string; id: string; text: string; done: boolean; phase: string; after?: string | null };

export type ProjectPageOptions = {
  /** The project tree (default: one project "alpha" with no sessions). */
  projects?: Project[];
  /** A state per session id; a session with one has an open terminal (stopped: closed). */
  states?: Record<string, SessionState>;
  /** The selected project's id at load (projectsUi.selectedProjectId). */
  selected?: string;
  /** app.js's activeTab at load (default 'projects'). */
  activeTab?: string;
  /** A project window: the query of the URL. */
  window?: { projectId: string; tab?: string; compare?: object | string; file?: object | string };
  localStorage?: Record<string, string>;
  /** Per project id: the contents of CLAUDE.md, plan-tracker.md, todos.md. */
  files?: Record<string, Record<string, string>>;
  /** Per project id: getProjectPlan's result, or a function (id) that gives it. */
  plan?: Record<string, PlanData | ((id: string) => unknown)>;
  /** Per project id: getProjectGitStatus's result, or a function (id, options) that gives it. */
  git?: Record<string, object | ((id: string, options: unknown) => unknown)>;
  /** Per project id: listRecentProjectFiles's result, or a function (id) that gives it. */
  recent?: Record<string, object | ((id: string) => unknown)>;
  /** More canned window.api results (a function gets the call's arguments). */
  results?: Record<string, unknown>;
  /** app.js's visibleSessionCount (default 10). */
  visibleCount?: number;
  /** Keep what the scripts called while loading in the first snapshot (default: dropped). */
  keepLoad?: boolean;
  /** cachedProjectTreeAll is a copy of the tree, not the same object. */
  separateTrees?: boolean;
  /** The project page's tab bar is wider than its box (800 of 1000 px). */
  tabsOverflow?: boolean;
  /** More globals, set before any script. */
  extra?: Record<string, unknown>;
  dialogs?: { confirm?: boolean; prompt?: string | null };
};

/** An item of the menu showContextMenu is given. */
export type MenuItem = { label?: string; head?: string; sep?: boolean; hint?: string; icon?: unknown; disabled?: boolean; submenu?: MenuItem[]; onClick?: () => unknown };

export type MenuAt = { anchor?: Element; x?: number; y?: number };

export type OpenSession = { session: Session; element: HTMLElement; closed: boolean; terminal: { focus(): void } };

export type ProjectsUi = {
  selectedProjectId: string | null;
  navigationByProject: Map<string, { tab: string; sessionId: string | null }>;
  trackByProject: Record<string, string | undefined>;
  groupMode: string;
  expandedProjects: Record<string, boolean>;
  otherOpen: boolean;
  otherFolders: Record<string, boolean>;
  expandedLists: Record<string, boolean>;
  working: boolean;
  doneCardsOpen: Record<string, boolean>;
  archivedOpen: Record<string, boolean>;
  files: Map<string, unknown>;
};

export type TaskList = { tasks: Array<{ name: string; run: { running: boolean } | null }> };
export type FilesUi = { root: string | null };
export type FilesState = { selected: string | null; expanded: Set<string>; cache: { clear(): void } };
export type Group = { key: string; unlimited?: boolean; sessions: Session[] };
export type LaunchTarget = { projectPath?: string; projectId?: string };
export type PlanState = { data: PlanData | null; error: string | null };
export type Popover = { element: Element; anchor: Element } | null;
type Draw = (project: Project, body: HTMLElement) => void;
type Items = (...args: never[]) => MenuItem[];

/** The globals of views/project-page (and project-window.js) the scenarios call. */
export type ProjectPageGlobals = {
  projectsUi: ProjectsUi;
  hideProjectChrome(): void;
  showRememberedProjectView(): void;
  showProjectHome(): void;
  showProjectOverview(): void;
  showProjectTab(project: Project | undefined, tab: string): void;
  setProjectTab(projectId: string, tab: string): void;
  leaveProjectViews(): void;
  refreshProjectViews(options?: { reason?: string }): void;
  ensureWorkingTerminalVisible(project: Project | undefined, options?: { refit?: boolean }): void;
  cardSessionKey(sessions: Session[] | undefined): string;
  applySessionStatus(project: Project | undefined): void;
  onSessionShown(sessionId: string): void;
  onMessagesShown(session: Session | undefined): void;
  onTaskLogShown(): void;
  enterWorking(project: Project | undefined, session: Session | null | undefined): void;
  syncWorkingHeaderHeight(): boolean;
  leaveWorking(): void;
  rememberProjectSession(projectId: string, sessionId: string): void;
  renderOverview(): void;
  renderPlanMeta(project: Project | undefined): void;
  renderPlanTab(project: Project | undefined, body: HTMLElement | null, tab: string): void;
  renderSideCards(project: Project | undefined, side: HTMLElement | null): void;
  reloadPlanAndRender(project: Project | undefined, state: PlanState): Promise<void>;
  planState(project: Project | undefined): PlanState;
  planKindFor(name: string): 'todos' | 'plan';
  planSignature(state: PlanState, tab: string): string;
  linksFor(data: PlanData | null, kind: string, text: string): PlanLink[];
  linkedSessions(data: PlanData | null, kind: string, text: string): Array<{ session: Session; link: PlanLink }>;
  phasePrompt(data: PlanData, phase: PlanPhase | undefined): string;
  todoPrompt(data: PlanData, item: PlanItem | undefined): string;
  fileKey(project: Project | undefined, name: string): string;
  fileContent(project: Project | undefined, name: string): string | null;
  openProjectFileInEditor(project: Project | undefined, name: string): void;
  recentFilesHtml(project: { id: string }): string;
  loadRecentFiles(project: Project | undefined): Promise<unknown>;
  folderGit(project: Project | undefined, folder: Folder): object | null;
  folderBranch(project: Project | undefined, folder: Folder): string;
  folderChipLabel(project: Project | undefined, folder: Folder): string;
  folderChipLabelHtml(project: Project | undefined, folder: Folder): string;
  folderModeText(project: Project | undefined, folder: Folder): string;
  folderSettingsText(project: Project | undefined, folder: Folder): string;
  folderChipHtml(project: Project | undefined, folder: Folder): string;
  bindDetachButtons(project: Project | undefined, root: ParentNode, selector: string): void;
  loadProjectGit(project: Project | undefined, options?: { force?: boolean }): Promise<boolean>;
  applyGitStatus(project: Project | undefined): void;
  switchProjectWindowTab(project: Project | undefined, tab: string): Promise<void>;
  openProjectTabWindow(project: Project | undefined, tab: string): Promise<unknown>;
  tabWithWindow(tab: string, tabButton: string): string;
  projectWindowHeaderHtml(project: Project | undefined, tabName: string): string;
  showProjectWindow(): unknown;
  sessionsOfTrack(project: Project | undefined, trackKey: string | null): Session[];
  buildTrackCard(project: Project | undefined, track: Track | null | undefined): HTMLElement;
  showTrackInDrawer(project: Project | undefined, key: string): void;
  revealSessionInProjects(sessionId: string): boolean;
  trackGroupIndex(project: Project | undefined, key: string): number;
  flashSaved(element: Element | null): void;
  shortPathLabel(path: string): string;
  buildCwdField(project: Project | undefined, current: string | null | undefined, firstOptionLabel: string, extraOptions: Array<{ value: string; label: string }> | null, onChange: (cwd: string | null) => void): HTMLElement;
  showMovePopover(session: Session | undefined, anchor: Element): void;
  closeProjectPopover(): void;
  dismissProjectPopover(event: Event | { target: EventTarget }): void;
  openProjectPopover: Popover;
};

/** What app.js and its neighbours give the page: its state, and the stand-ins that record. */
export type ProjectStandIns = {
  __loadPageScript(name: string): void;
  __setState(id: string, next: SessionState | null): void;
  __addSession(projectId: string, session: Session, state?: SessionState, trackId?: string | null): void;
  __overviewOpen: boolean;
  __overviewScope: string | null;
  __stoppedShown?: Set<string>;
  __gitView?: string;
  __pickedIcon?: unknown;
  /** A scenario sets it, and sets it back to undefined. */
  __iconError: string | undefined;
  __moveTargets?: string[];
  sessionMap: Map<string, Session>;
  openSessions: Map<string, OpenSession>;
  activePtyIds: Set<string>;
  attentionSessions: Set<string>;
  responseReadySessions: Set<string>;
  sessionBusyState: Map<string, boolean>;
  sessionSubagentState: Map<string, unknown>;
  pendingSessions: Map<string, unknown>;
  tasksByPath: Map<string, TaskList>;
  showArchived: boolean;
  searchMatchIds: Set<string> | null;
  searchInput: { value: string };
  searchExcluded: { sessions: Set<string>; projects: Set<string> };
  cachedProjectTree: { projects: Project[] };
  cachedProjectTreeAll: { projects: Project[] };
  cachedProjects: unknown[];
  cachedAllProjects: unknown[];
  sessionMaxAgeDays: number;
  visibleSessionCount: number;
  activeSessionId: string | null;
  activeTab: string;
  activeTaskView: { id: string } | null;
  gridViewActive: boolean;
  isMac: boolean;
  projectsContent: HTMLElement;
  placeholder: HTMLElement | null;
  terminalArea: HTMLElement | null;
  terminalHeader: HTMLElement | null;
  terminalsEl: HTMLElement | null;
  jsonlViewer: HTMLElement | null;
  FILES_LIST_TTL_MS: number;
  CSS: { escape(value: string): string };
  ResizeObserver: unknown;
  sessionEventTime(session: Session): number;
  closeSessionOverview(): void;
  isSessionOverviewOpen(): boolean;
  overviewProjectScope(): string | null;
  sessionsTabMode(project: Project): string;
  setSessionsTabMode(project: Project | undefined, mode: string): void;
  showProjectCards(): void;
  showProjectChat(): void;
  showProjectTerminal(): void;
  syncSessionsBar(): void;
  projectHasOpenSessions(project: Project): boolean;
  stoppedSessionShown(id: string): boolean;
  showStoppedSession(): void;
  hideAllViewers(): void;
  fitAndScroll(entry: OpenSession): void;
  showSession(id: string): void;
  selectSession(session?: Session): void;
  openSession(session?: Session): void;
  openRawTerminalSession(target: LaunchTarget): void;
  loadProjects(): Promise<void>;
  launchNewSession(target: LaunchTarget, options: object): Promise<string>;
  resolveDefaultSessionOptions(target: unknown): Promise<object>;
  isProjectSnoozed(project: Project): boolean;
  noteScreen(): void;
  isSessionRunning(id: string): boolean;
  sessionStarColor(): string;
  starIconSvg(filled: boolean): string;
  toggleSessionStar(): void;
  sessionMemoryElement(id: string): HTMLElement;
  paintSessionMemory(): void;
  forgetTerminalHistory(): void;
  dismissSession(): void;
  pollActiveSessions(): void;
  openFileInWindow(): void;
  projectWokeAt(): number | null;
  projectSnoozedKey(): string;
  showTaskPopover(): void;
  showProjectScheduleMenu(): void;
  openProjectNote(): void;
  promptNewTrack(): void;
  removeProjectFlow(): void;
  toggleProjectDone(): void;
  wakeProject(): void;
  toggleTrackDone(project: Project, track: Track, patch: (change: { status: string }) => void): void;
  deleteTrackFlow(): void;
  detachFolderFlow(): void;
  drawWithFilesViewFromMain(project: Project, draw: () => void): void;
  leaveFilesViewForWindow(): void;
  setupWindowPin(): void;
  pickProjectIconFile(): Promise<unknown>;
  makeProjectIcon(file: unknown): Promise<string>;
  projectStatusChip(project: Project): string;
  repoWebLinkHtml(path: string): string;
  bindRepoWebLinks(): void;
  projectGitView(): string;
  applyWorktreeSessionCounts(): void;
  renderFilesTab: Draw;
  renderProjectGitWorkspace: Draw;
  renderKnowledgeTab: Draw;
  renderEnvTab: Draw;
  renderNoteWindow: Draw;
  gitGraphRenderCompareView(body: HTMLElement): void;
  gitGraphRenderFileWindow(body: HTMLElement): void;
  knRenderSideCard(): Promise<void>;
  renderProjectLanguageServers(): void;
  filesUi(project: Project): FilesUi | undefined;
  filesState(project: Project, root: string): FilesState | undefined;
  showContextMenu(menu: MenuItem[], at?: MenuAt): void;
  renderProjectList(): void;
  refreshProjectCounts(): void;
  refreshProjectDrawers(): void;
  setSessionGroupMode(mode: string): void;
  refreshProjectDrawer(id: string): void;
  groupSessions(project: Project, mode: string): Group[];
  paneGroupMode(project: Project): string;
  projectMenuItems: Items;
  trackMenuItems: Items;
  sessionMoveItems: Items;
  sessionMenuItems: Items;
  sessionWindowMenuItems: Items;
  showNewSessionMenu(): void;
  attachFolderAsk(): void;
  launchFromTrack(): void;
};

export type Rect = { left: number; top: number; width: number; height: number; right: number; bottom: number; x: number; y: number };

/** The prototypes project-page.js patches: jsdom has no geometry and no scrolling. */
type PatchedElements = {
  Element: { prototype: { scrollLeft: number; scrollBy(options: { left?: number }): void; scrollIntoView(options?: unknown): void } };
  HTMLElement: { prototype: Omit<HTMLElement, 'getBoundingClientRect'> & { getBoundingClientRect(): Rect } };
};

export type ProjectWindow = Omit<DomWindow, 'Element' | 'HTMLElement'> & PatchedElements & ProjectPageGlobals & ProjectStandIns;

export type ResizeEntry = { callback: StandInObserver['callback']; targets: Element[] };

export type SnapOptions = { selectors?: Record<string, string>; extra?: Record<string, unknown> };

/** What loadProjectPage gives. */
export type ProjectPage = {
  env: LegacyEnv<ProjectWindow>;
  w: ProjectWindow;
  doc: Document;
  log: string[];
  snap(label: string, more?: SnapOptions): object;
  nodeHtml(node: Node): string;
  open(id?: string, tab?: string): Promise<void>;
  menu(): MenuItem[] | null;
  menuClick(...labels: string[]): Promise<unknown>;
  resize(selector?: string): Promise<void>;
  drag(selector: string, type: string, files?: Array<{ path?: string; bad?: boolean }>): Promise<void>;
  geometry: { header: number; tabsWidth: number; tabWidth: number };
  observers: ResizeEntry[];
  tabModes: Map<string, string>;
  filesStates: Map<string, FilesState>;
  project(id: string): Project;
  projects: Project[];
  legacy: boolean;
  mode: 'legacy' | 'mixed' | 'converted';
};

export type AddStep = (label: string, more?: SnapOptions) => void;

export type Scenario = (golden: import('./env').Golden) => Promise<object>;

/** shared/src/plan-parser.ts, the functions the fake plan uses. */
/** The files of the fake plan. */
export type PlanFile = 'plan-tracker.md' | 'todos.md';
export type PlanText = Record<PlanFile | 'CLAUDE.md', string> & { [file: string]: string };

export type PlanParser = {
  parsePlan(text: string): Plan;
  parseTodos(text: string): PlanItem[];
  toggleLine(content: string, line: number, done: boolean): { ok: boolean; content: string };
  setLineText(content: string, line: number, text: string): { ok: boolean; content: string };
  appendItem(content: string, text: string, heading: string): string;
};
