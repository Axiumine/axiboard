// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the Sessions list share: the page it reads (env.ts) as a stand-in each test sets as it needs, and the
// data a row, a slug group, a list and a folder hold.
import { vi } from 'vitest';
import type { OrderEntry, SidebarFolder, SidebarSession } from '../types';
import type { SessionListPrefs } from '../session-list';
import type { FolderData, SessionRowData, SessionsListData, SlugGroupData, WorktreeData } from './model';

type Launch = (session: SidebarSession, index: unknown) => string;

/** The page's state and functions, as the list reads them. */
export interface FakeEnv {
  activePtyIds: Set<string>;
  pendingSessions: Map<string, { exited?: boolean }>;
  openSessions: Map<string, { closed?: boolean }>;
  attentionSessions: Set<string>;
  responseReadySessions: Set<string>;
  sessionBusyState: Map<string, boolean>;
  sessionSubagentState: Map<string, boolean> | undefined;
  searchMatchIds: Set<string> | null;
  sessionListPrefs: SessionListPrefs;
  visibleSessionCount: number;
  sessionMaxAgeDays: number;
  hideSidebarMessageCount: boolean;
  sortedOrder: OrderEntry[];
  expandedSlugs: Set<string>;
  projectRootLabel: ((projectPath: string) => string | null) | undefined;
  projectFolderMode: ((projectPath: string) => string | null) | undefined;
  projectForSession: ((session: SidebarSession) => { project?: { name: string } } | null | undefined) | undefined;
  isDismissibleSession: ((sessionId: string) => boolean) | undefined;
  scheduleChipHtml: ((session: SidebarSession, options?: { compact?: boolean }) => string) | undefined;
  launchChipHtml: Launch | undefined;
  trackTagHtml: ReturnType<typeof vi.fn<(session: SidebarSession) => string>>;
  sessionActivity: ReturnType<typeof vi.fn<(session: SidebarSession) => string>>;
  grouping: ReturnType<typeof vi.fn<() => null>>;
  getExpandedSlugs: ReturnType<typeof vi.fn<() => Set<string>>>;
  saveExpandedSlugs: ReturnType<typeof vi.fn>;
  leaveOutOfSearch: ReturnType<typeof vi.fn>;
  markUnread: ReturnType<typeof vi.fn>;
  clearUnread: ReturnType<typeof vi.fn>;
  refreshSidebar: ReturnType<typeof vi.fn>;
  selectSession: ReturnType<typeof vi.fn>;
  forkSession: ReturnType<typeof vi.fn>;
  showContextMenu: ReturnType<typeof vi.fn>;
  showTaskPopover: ReturnType<typeof vi.fn>;
  showNewSessionPopover: ReturnType<typeof vi.fn>;
  showFolderScheduleMenu: ReturnType<typeof vi.fn>;
  openSettingsViewer: ReturnType<typeof vi.fn>;
  sessionMemoryElement: ReturnType<typeof vi.fn<(sessionId: string) => HTMLElement>>;
  paintSessionMemory: ReturnType<typeof vi.fn<(element: HTMLElement) => void>>;
  currentLaunchIndex: ReturnType<typeof vi.fn<() => unknown>>;
  decorateScheduleButton: ReturnType<typeof vi.fn<(button: HTMLElement, schedules: unknown[]) => void>>;
  schedulesForFolder: ReturnType<typeof vi.fn<(projectPath: string) => unknown[]>>;
  createProjectTaskButton: ReturnType<typeof vi.fn<(project: SidebarFolder, worktree?: boolean) => HTMLElement | null>>;
  /** Back to what a page with nothing going on holds. */
  reset(): void;
}

export const fakeEnv: FakeEnv = {
  activePtyIds: new Set(),
  pendingSessions: new Map(),
  openSessions: new Map(),
  attentionSessions: new Set(),
  responseReadySessions: new Set(),
  sessionBusyState: new Map(),
  sessionSubagentState: undefined,
  searchMatchIds: null,
  sessionListPrefs: { status: 'all', pinned: 'all', order: 'recent', groupByFolders: true },
  visibleSessionCount: 10,
  sessionMaxAgeDays: 30,
  hideSidebarMessageCount: false,
  sortedOrder: [],
  expandedSlugs: new Set(),
  projectRootLabel: undefined,
  projectFolderMode: undefined,
  projectForSession: undefined,
  isDismissibleSession: undefined,
  scheduleChipHtml: undefined,
  launchChipHtml: undefined,
  trackTagHtml: vi.fn(),
  sessionActivity: vi.fn(),
  grouping: vi.fn(),
  getExpandedSlugs: vi.fn(),
  saveExpandedSlugs: vi.fn(),
  leaveOutOfSearch: vi.fn(),
  markUnread: vi.fn(),
  clearUnread: vi.fn(),
  refreshSidebar: vi.fn(),
  selectSession: vi.fn(),
  forkSession: vi.fn(),
  showContextMenu: vi.fn(),
  showTaskPopover: vi.fn(),
  showNewSessionPopover: vi.fn(),
  showFolderScheduleMenu: vi.fn(),
  openSettingsViewer: vi.fn(),
  sessionMemoryElement: vi.fn(),
  paintSessionMemory: vi.fn(),
  currentLaunchIndex: vi.fn(),
  decorateScheduleButton: vi.fn(),
  schedulesForFolder: vi.fn(),
  createProjectTaskButton: vi.fn(),
  reset() {
    this.activePtyIds = new Set();
    this.pendingSessions = new Map();
    this.openSessions = new Map();
    this.attentionSessions = new Set();
    this.responseReadySessions = new Set();
    this.sessionBusyState = new Map();
    this.sessionSubagentState = undefined;
    this.searchMatchIds = null;
    this.sessionListPrefs = { status: 'all', pinned: 'all', order: 'recent', groupByFolders: true };
    this.visibleSessionCount = 10;
    this.sessionMaxAgeDays = 30;
    this.hideSidebarMessageCount = false;
    this.sortedOrder = [];
    this.expandedSlugs = new Set();
    this.projectRootLabel = undefined;
    this.projectFolderMode = undefined;
    this.projectForSession = undefined;
    this.isDismissibleSession = undefined;
    this.scheduleChipHtml = undefined;
    this.launchChipHtml = undefined;
    for (const fn of [this.saveExpandedSlugs, this.leaveOutOfSearch, this.markUnread, this.clearUnread, this.refreshSidebar, this.selectSession, this.forkSession, this.showContextMenu, this.showTaskPopover, this.showNewSessionPopover, this.showFolderScheduleMenu, this.openSettingsViewer, this.decorateScheduleButton])
      fn.mockReset();
    this.getExpandedSlugs.mockReset().mockImplementation(() => this.expandedSlugs);
    this.sessionMemoryElement.mockReset().mockImplementation((sessionId) => {
      const element = document.createElement('span');
      element.className = 'session-ram';
      element.dataset.sessionId = sessionId;
      return element;
    });
    this.paintSessionMemory.mockReset();
    this.trackTagHtml.mockReset().mockReturnValue('');
    this.sessionActivity.mockReset().mockReturnValue('');
    this.currentLaunchIndex.mockReset().mockReturnValue('launch-index');
    this.schedulesForFolder.mockReset().mockReturnValue([]);
    this.createProjectTaskButton.mockReset().mockReturnValue(null);
  },
};

/** A session as the page's caches hold it. */
export function sessionData(sessionId: string, extra: Partial<SidebarSession> = {}): SidebarSession {
  return { sessionId, modified: '2026-06-15T11:00:00.000Z', summary: `Summary of ${sessionId}`, projectPath: '/work/demo', ...extra };
}

/** A folder of the Sessions tab. */
export function folderData(projectPath: string, sessions: SidebarSession[], extra: Partial<SidebarFolder> = {}): SidebarFolder {
  return { projectPath, sessions, ...extra };
}

/** A row as the model makes it, with every control drawn. */
export function rowData(sessionId: string, extra: Partial<SessionRowData> = {}): SessionRowData {
  return {
    kind: 'session',
    id: `si-${sessionId}`,
    sessionId,
    session: sessionData(sessionId),
    className: 'session-item',
    active: false,
    folderLabel: '',
    title: `Summary of ${sessionId}`,
    starred: false,
    pinTitle: 'Pin session',
    pinColor: '',
    starHtml: '<svg data-star="outline"></svg>',
    markTitle: 'Claude session',
    markIconHtml: '<svg data-mark="claude"></svg>',
    leaveOut: false,
    timeTitle: sessionId,
    timeText: '1h ago',
    scheduleChipHtml: null,
    launchChipHtml: null,
    archiveButton: true,
    archiveTitle: 'Archive',
    forkButton: true,
    unreadTitle: 'Mark as unread',
    unreadIconHtml: '<svg data-unread="mark"></svg>',
    dismissible: false,
    stopTitle: 'Stop session',
    owner: null,
    folder: null,
    trackHtml: '',
    ram: { props: { className: 'session-ram' }, text: '' },
    ...extra,
  };
}

/** A slug group of rows: with `promoted` rows running, or every row in `all`. */
export function slugData(id: string, rows: { promoted?: SessionRowData[]; rest?: SessionRowData[]; all?: SessionRowData[] }, extra: Partial<SlugGroupData> = {}): SlugGroupData {
  const promoted = rows.promoted ?? [];
  const rest = rows.rest ?? [];
  const all = rows.all ?? [];
  return {
    kind: 'slug',
    id,
    expanded: false,
    hasPromoted: promoted.length > 0,
    name: `Group ${id}`,
    hasRunning: promoted.length > 0,
    countText: `${promoted.length + rest.length + all.length} sessions`,
    timeText: '2h ago',
    folder: '',
    promoted,
    rest,
    all,
    ordered: promoted.length > 0 ? [...promoted, ...rest] : all,
    ...extra,
  };
}

/** A list of items, the older ones behind the "+ N older" toggle. */
export function listData(folderKey: string, kind: SessionsListData['kind'], visible: SessionsListData['visible'], older: SessionsListData['older'] = []): SessionsListData {
  const olderRows = older.flatMap((item) => (item.kind === 'session' ? [item] : item.ordered));
  return { id: `sessions-${folderKey}`, folderKey, kind, visible, older, olderCount: olderRows.filter((row) => !row.session.archived).length, olderRows };
}

/** A worktree under a folder. */
export function worktreeData(id: string, list: SessionsListData, extra: Partial<WorktreeData> = {}): WorktreeData {
  return { project: folderData(`/repo/.claude/worktrees/${id}`, []), id, name: id, taskButtonHtml: null, collapsed: false, list, ...extra };
}

/** A folder with its list and worktrees. */
export function folderModel(id: string, list: SessionsListData, extra: Partial<FolderData> = {}): FolderData {
  return {
    project: folderData(`/work/${id}`, []),
    id,
    title: `/work/${id}`,
    shortName: id,
    inProject: false,
    branchMark: false,
    taskButtonHtml: null,
    scheduleButtonHtml: '<button class="project-schedule-btn"></button>',
    collapsed: false,
    list,
    worktrees: [],
    ...extra,
  };
}
