// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The world of the Session Overview panel's coverage tests (src/renderer/views/overview/panel.coverage-*.test.tsx): the
// modules panel.ts imports, as stand-ins that read one mutable `world` and record their calls in `fns`. The tests give
// each vi.mock a factory that returns one of these: vi.mock('./overview', async () => (await import('<rel>/testing/overview-panel-world')).overviewMock()).
import { vi } from 'vitest';

type Obj = Record<string, unknown>;
export interface WorldSession {
  sessionId: string;
  projectPath?: string;
  name?: string;
  project?: { id: string; name: string };
  [key: string]: unknown;
}
export interface WorldResults {
  total: number;
  runningIds: string[];
}

/** The recorded calls of the stand-ins. */
export const fns = {
  openSessionOverview: vi.fn<() => void>(),
  refreshSessionOverview: vi.fn<(options?: unknown) => void>(),
  setOverviewPrefs: vi.fn<(patch?: unknown) => void>(),
  restoreTerminalArea: vi.fn<() => void>(),
  refreshSidebar: vi.fn<() => void>(),
  showContextMenu: vi.fn<(items: unknown, options?: unknown) => void>(),
  showAddProjectDialog: vi.fn<(options: { onAdded(path: string): void }) => void>(),
  showNewSessionPopover: vi.fn<(folder: unknown, anchor: unknown) => void>(),
  confirmStopWork: vi.fn<(project: unknown, running: unknown, options: unknown) => Promise<boolean>>(),
  stopRunningWork: vi.fn<(running: unknown) => Promise<unknown>>(),
  newSessionItems: vi.fn<(project: unknown) => unknown>(),
};

/** Objects the stand-ins hand to panel.ts once, when it loads: they are reset in place, never replaced. */
const shared = {
  ovState: { page: 0 },
  app: {
    activeTab: 'sessions',
    cachedProjectTreeAll: undefined as unknown,
    cachedProjectTree: undefined as unknown,
    cachedAllProjects: undefined as { projectPath?: string; folder?: string; sessions?: unknown[] }[] | undefined,
    cachedProjects: undefined as { projectPath?: string; folder?: string; sessions?: unknown[] }[] | undefined,
  },
  els: { sessionFilters: { style: { display: '' } }, searchBar: { style: { display: '' } }, sidebarContent: { style: { display: '' } } },
  open: new Map<string, { session?: WorldSession } | undefined>(),
  busy: new Map<string, boolean>(),
  sessionById: new Map<string, WorldSession>(),
};

/** The Overview's default choices, a fresh copy each time (the same as session-overview-model.ts overviewDefaults). */
const defaultPrefs = () => ({
  includeClosed: false,
  showArchived: false,
  filters: { status: 'all', pinned: 'all', clis: [] as string[], period: 'any', place: null as unknown },
  sort: { by: 'activity', dir: 'desc' },
  group: { by: 'none', display: 'sections', axis: 'across', fit: false, collapsed: [] as string[] },
  layout: { mode: 'grid-fit', cols: 2, rows: 2, cardWidth: 560, cardHeight: 450 },
  search: { inMessages: false, which: 'first', n: 1 },
  dock: null,
});

const freshWorld = () => ({
  /** The page's saved choices, and the ones the page applies (a project's scope narrows them). */
  prefs: defaultPrefs() as Obj & { search: Obj; filters: Obj; sort: Obj; group: Obj; layout: Obj },
  applied: null as Obj | null,
  scope: null as string | null,
  sessions: [] as WorldSession[],
  results: null as WorldResults | null,
  ready: true,
  unavailable: false,
  snoozed: ((): boolean => false) as (project: unknown) => boolean,
  eventTime: ((): number => 0) as (session: unknown) => number,
});

/** What the stand-ins read; `resetWorld` gives it back its first state and clears the recorded calls. */
export const world = { ...freshWorld(), ...shared };

export function resetWorld(): void {
  Object.assign(world, freshWorld());
  shared.ovState.page = 0;
  Object.assign(shared.app, { activeTab: 'sessions', cachedProjectTreeAll: undefined, cachedProjectTree: undefined, cachedAllProjects: undefined, cachedProjects: undefined });
  shared.els.sessionFilters.style.display = '';
  shared.els.searchBar.style.display = '';
  shared.els.sidebarContent.style.display = '';
  shared.open.clear();
  shared.busy.clear();
  shared.sessionById.clear();
  for (const fn of Object.values(fns)) fn.mockReset();
  fns.confirmStopWork.mockResolvedValue(true);
  fns.stopRunningWork.mockResolvedValue(undefined);
}

export const overviewMock = (): Obj => ({
  ensureOverviewPrefs: () => world.prefs,
  isSessionOverviewReady: () => world.ready,
  openSessionOverview: fns.openSessionOverview,
  overviewAppliedPrefs: () => world.applied ?? world.prefs,
  overviewFolderLabel: (path: string) => `label ${path}`,
  overviewFolderOf: (session: WorldSession) => ({ key: session.projectPath ?? '', label: (session.projectPath ?? '').split('/').pop() ?? '' }),
  overviewLastResults: () => world.results,
  overviewProjectOf: (session: WorldSession) => session.project ?? null,
  overviewProjectScope: () => world.scope,
  overviewSessions: () => world.sessions,
  ovState: world.ovState,
  refreshSessionOverview: fns.refreshSessionOverview,
  sessionOverviewUnavailable: () => world.unavailable,
  setOverviewPrefs: fns.setOverviewPrefs,
});

export const stateMock = (): Obj => ({
  app: world.app,
  el: (name: keyof typeof shared.els) => shared.els[name],
  openSessions: world.open,
  sessionBusyState: world.busy,
  sessionMap: () => world.sessionById,
});

export const otherMocks = {
  activity: (): Obj => ({ sessionEventTime: (session: unknown) => world.eventTime(session) }),
  sidebarControls: (): Obj => ({ refreshSidebar: fns.refreshSidebar }),
  tabs: (): Obj => ({ restoreTerminalArea: fns.restoreTerminalArea }),
  contextMenu: (): Obj => ({ showContextMenu: fns.showContextMenu }),
  icons: (): Obj => ({ PICONS: new Proxy({}, { get: (_t, name) => (size: number) => `<i class="${String(name)}-${size}"></i>` }) }),
  dialogs: (): Obj => ({ showAddProjectDialog: fns.showAddProjectDialog }),
  newSessionPopover: (): Obj => ({ showNewSessionPopover: fns.showNewSessionPopover }),
  flows: (): Obj => ({ projectFlows: () => ({ confirmStopWork: fns.confirmStopWork, stopRunningWork: fns.stopRunningWork, isProjectSnoozed: (project: unknown) => world.snoozed(project) }) }),
  menusItems: (): Obj => ({ newSessionItems: fns.newSessionItems }),
  listRows: (): Obj => ({
    projectListGroups: (projects: { starred?: boolean }[], options: { isSnoozed(project: unknown): boolean }) => ({
      starred: projects.filter((p) => !options.isSnoozed(p) && p.starred),
      active: projects.filter((p) => !options.isSnoozed(p) && !p.starred),
      snoozed: projects.filter((p) => options.isSnoozed(p)),
    }),
    projectSortTime: () => 0,
  }),
};
