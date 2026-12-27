// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The demo data of the sidebar's project list, and the names of its world that are page globals (list-world.ts).

export const NOW = Date.UTC(2026, 0, 1, 12);
export const HOME = '/work/demo';
const MIN = 60_000;
const DAY = 86_400_000;

export type Json = Record<string, unknown>;
// ---- Demo data ----

const at = (minutesAgo: number): number => NOW - minutesAgo * MIN;
let counter = 0;
/** A session row as the sidebar's tree has it. */
export const session = (sessionId: string, minutesAgo: number, fields: Json = {}): Json => ({
  sessionId,
  type: 'claude',
  runtime: 'claude',
  name: null,
  summary: `Work on ${sessionId}`,
  projectPath: `${HOME}/shop`,
  event: at(minutesAgo),
  modified: new Date(at(minutesAgo)).toISOString(),
  messageCount: 3 + (counter++ % 4),
  ...fields,
});

const SHOP_T1 = [session('a1', 5, { state: 'running', trackId: 't1' }), session('a2', 180, { trackId: 't1' })];
const SHOP_ARCHIVED = [session('a5', 3000, { archived: 1 })];

export const SHOP = (): Json => ({
  id: 'p1',
  name: 'Shop <demo>',
  slug: 'shop',
  root: `${HOME}/shop`,
  status: 'active',
  starred: true,
  starRank: 1,
  folders: [
    { path: `${HOME}/shop`, mode: 'in-place' },
    { path: `${HOME}/shop.worktrees/feat`, mode: 'worktree', branch: 'feat/cart' },
  ],
  tracks: [
    { id: 't1', name: 'Build', cwd: `${HOME}/shop/app`, cli: 'claude', status: 'active', sessions: SHOP_T1.map((s) => ({ ...s })) },
    { id: 't2', name: 'Docs', cwd: null, cli: null, status: 'done', sessions: [] },
  ],
  sessions: [session('a3', 2 * 1440, { projectId: 'p1' }), session('a4', 1440, { projectId: 'p1', starred: 1, pinRank: 0 })],
  archivedSessions: SHOP_ARCHIVED.map((s) => ({ ...s })),
});
export const WEB = (): Json => ({
  id: 'p2',
  name: 'Web',
  slug: 'web',
  root: `${HOME}/web`,
  status: 'active',
  starred: true,
  starRank: 0,
  folders: [],
  tracks: [],
  sessions: [session('b1', 2, { state: 'attention', projectId: 'p2' }), session('b2', 30, { state: 'running', projectId: 'p2' })],
});
/** Twelve older sessions (the "Older" group is longer than the drawer's limit), two pinned, one running. */
export const BLOG = (): Json => ({
  id: 'p3',
  name: 'Blog',
  slug: 'blog',
  root: `${HOME}/blog`,
  status: 'active',
  starred: false,
  folders: [],
  tracks: [{ id: 't3', name: 'Posts', cwd: null, cli: 'codex', status: 'active', sessions: [session('c16', 90, { trackId: 't3' })] }],
  sessions: [...Array.from({ length: 12 }, (_, i) => session(`c${i + 1}`, 40 * 1440 + i * 10, { projectId: 'p3' })), session('c13', 6 * 1440, { projectId: 'p3', starred: 1, pinRank: 1 }), session('c14', 5 * 1440, { projectId: 'p3', starred: 1, pinRank: 0 }), session('c15', 1, { projectId: 'p3', state: 'running' })],
});
export const NAP = (): Json => ({
  id: 'p4',
  name: 'Nap',
  slug: 'nap',
  root: `${HOME}/nap`,
  status: 'active',
  starred: false,
  folders: [],
  tracks: [],
  snoozedUntil: new Date(NOW + 3 * DAY).toISOString(),
  snoozedAt: new Date(NOW - DAY).toISOString(),
  sessions: [session('d1', 60, { projectId: 'p4' })],
});
export const OLD = (): Json => ({
  id: 'p5',
  name: 'Old',
  slug: 'old',
  root: `${HOME}/old`,
  status: 'done',
  starred: false,
  folders: [],
  tracks: [],
  sessions: [session('e1', 20 * 1440, { projectId: 'p5' })],
});
/** Woke from a snooze and not opened yet. */
export const WOKE = (): Json => ({
  id: 'p6',
  name: 'Woke',
  slug: 'woke',
  root: `${HOME}/woke`,
  status: 'active',
  starred: false,
  folders: [],
  tracks: [],
  snoozedUntil: new Date(NOW - 2 * 60 * MIN).toISOString(),
  snoozedAt: new Date(NOW - DAY).toISOString(),
  sessions: [session('f1', 1000, { projectId: 'p6' })],
});

/** A project with nothing in it, and a track with nothing in it. */
export const EMPTY = (): Json => ({
  id: 'p8',
  name: 'Empty',
  slug: 'empty',
  root: `${HOME}/empty`,
  status: 'active',
  starred: false,
  folders: [],
  tracks: [{ id: 't9', name: 'Ideas', cwd: null, cli: null, status: 'active', sessions: [] }],
  sessions: [],
});

export const LOOSE_FOLDERS = (): Json[] => [
  { projectPath: `${HOME}/loose`, sessions: [session('o1', 10, { projectPath: `${HOME}/loose` }), session('o2', 2 * 1440, { projectPath: `${HOME}/loose` })] },
  { projectPath: `${HOME}/stale`, sessions: [session('o3', 10 * 1440, { projectPath: `${HOME}/stale` })] },
  { projectPath: `${HOME}/many`, sessions: Array.from({ length: 13 }, (_, i) => session(`m${i + 1}`, 60 + i, { projectPath: `${HOME}/many` })) },
];

export const defaultProjectsUi = (): Json => ({
  selectedProjectId: null,
  navigationByProject: new Map(),
  trackByProject: {},
  groupMode: 'time',
  expandedProjects: {},
  searchDrawerOverride: new Map(),
  otherOpen: false,
  otherFolders: {},
  expandedLists: {},
  working: false,
  doneOpen: false,
  snoozedOpen: false,
  doneCardsOpen: {},
  snoozedKey: '',
  archivedOpen: {},
  files: new Map(),
  git: new Map(),
  searchShown: [],
});

/** The names of the World that are page globals (all but the scenario knobs and the effects log). */
export const GLOBAL_NAMES = [
  'projectsContent',
  'projectViewer',
  'terminalHeader',
  'searchInput',
  'searchMatchIds',
  'searchExcluded',
  'cachedProjectTree',
  'cachedProjectTreeAll',
  'cachedProjects',
  'cachedAllProjects',
  'showArchived',
  'visibleSessionCount',
  'sessionMaxAgeDays',
  'activeSessionId',
  'sessionMap',
  'responseReadySessions',
  'projectsUi',
  'PROJECT_WINDOW_TAB_LABELS',
  'PICONS',
  'projectSessionsAll',
  'sessionEventTime',
  'sessionState',
  'fileContent',
  'archivedCounts',
  'groupState',
  'runningTasksFor',
  'findTreeProject',
  'starIconSvg',
  'markButtonHtml',
  'stateDot',
  'projectDotState',
  'isSessionRunning',
  'buildSessionRow',
  'buildArchivedSection',
  'archivedSessionsOf',
  'currentProjectTree',
  'projectSearchResults',
  'loadProjects',
  'loadProjectFiles',
  'projectSnoozedKey',
  'armProjectWakeTimer',
  'isProjectSnoozed',
  'showNewProjectDialog',
  'leaveOutOfSearch',
  'chooseProjectIcon',
  'showNewSessionPopover',
  'selectSession',
  'saveProjectsUi',
  'projectForSession',
  'selectedProject',
  'setActiveSession',
  'updateProjectStatusDots',
  'setProjectTab',
  'rememberProjectOverview',
  'showRememberedProjectView',
  'noteScreen',
  'trackColors',
  'launchFromTrack',
  'launchTargetFor',
  'currentLaunchIndex',
  'launchGroupOf',
  'launchMenuItems',
  'splitMenuItems',
  'splitLayouts',
  'launchTerminalSession',
  'resolveDefaultSessionOptions',
  'launchNewSession',
  'showNewSessionDialog',
  'openProjectTabWindow',
  'promptNewTrack',
  'showSquadDialog',
  'openProjectNote',
  'renameProjectFlow',
  'showScheduleDialog',
  'snoozeMenuItems',
  'stopAllInProject',
  'toggleProjectDone',
  'removeProjectFlow',
  'runningWorkInProject',
  'anyRunningWork',
  'sessionsOfTrack',
  'openSession',
  'showTrackInDrawer',
  'renameTrackFlow',
  'toggleTrackDone',
  'deleteTrackFlow',
  'pathBasename',
  'isPathInside',
  'sessionTitle',
  'persistTerminalSession',
  'confirmAndStopSession',
  'showResumeSessionDialog',
  'forkSession',
  'clearUnread',
  'markUnread',
  'refreshSidebar',
  'showJsonlViewer',
  'toggleSessionStar',
  'renameSessionFlow',
  'isDismissibleSession',
  'dismissSession',
  'toggleArchiveSession',
  'attachFolderFlow',
  'showContextMenu',
  'showPromptDialog',
  'forgetTerminalHistory',
  'AppTheme',
] as const;

/** A new world numbers its sessions' message counts from the start. */
export function restartSessions(): void {
  counter = 0;
}
