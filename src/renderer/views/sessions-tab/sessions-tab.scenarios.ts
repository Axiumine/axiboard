// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The neighbours of sessions-tab.ts as stand-ins, one set for the test files that drive it (each file mocks the modules
// with these factories: `vi.mock(path, async () => (await import('./sessions-tab.scenarios')).factories.name())`).
import { vi } from 'vitest';
import { app, openSessions, sessionMap } from '../../app/shell/state';
import { setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/window-mode';
import { partly } from '../../../../testing/stand-in';
import { must } from '../../../../testing/must';
import type { TerminalEntry } from '../../terminal/terminal-manager';

export interface Prefs {
  sort: { by: string; dir: string };
  filters: { status: string; pinned: string; clis: string[]; period: string; place: string };
  includeClosed: boolean;
}

export const basePrefs = (): Prefs => ({
  sort: { by: 'recent', dir: 'desc' },
  filters: { status: 'all', pinned: 'all', clis: [], period: 'any', place: '' },
  includeClosed: false,
});

export const m = {
  showSession: vi.fn(),
  refreshSidebar: vi.fn(),
  showContextMenu: vi.fn<(items: { label: string; onClick(): void }[], options: { anchor: Element }) => void>(),
  hideAllViewers: vi.fn(),
  enterWorking: vi.fn(),
  showProjectOverview: vi.fn(),
  placeTileDrop: vi.fn(),
  placeTileSplit: vi.fn(),
  tileDropTargetAt: vi.fn(),
  tileState: { tree: null as unknown },
  closeSessionOverview: vi.fn(),
  openSessionOverview: vi.fn(),
  refreshSessionOverview: vi.fn(),
  setOverviewPrefs: vi.fn(),
  overview: { open: false, scope: null as string | null, prefs: basePrefs(), applied: basePrefs() },
  panel: { search: '', typeSearch: vi.fn(), showIn: vi.fn(), hideIn: vi.fn(), hasPanel: true },
  ui: { working: true as unknown },
  project: null as { id: string; name?: string } | null,
  helpers: {
    selectedProject: vi.fn(),
    projectForSession: vi.fn(),
    projectTabSession: vi.fn(),
    setProjectTab: vi.fn(),
    sessionTitle: vi.fn(),
  },
  flows: {
    runningWorkInProject: vi.fn() as ReturnType<typeof vi.fn> | undefined,
    confirmStopWork: vi.fn(),
    stopRunningWork: vi.fn(),
  },
};

export const factories = {
  terminalManager: () => ({ showSession: m.showSession }),
  sidebarControls: () => ({ refreshSidebar: m.refreshSidebar }),
  contextMenu: () => ({ showContextMenu: m.showContextMenu }),
  plansController: () => ({ hideAllViewers: m.hideAllViewers }),
  routing: () => ({ enterWorking: m.enterWorking, showProjectOverview: m.showProjectOverview }),
  tileView: () => ({
    placeTileDrop: m.placeTileDrop,
    placeTileSplit: m.placeTileSplit,
    tileDropTargetAt: m.tileDropTargetAt,
    get tileState() {
      return m.tileState;
    },
  }),
  helpersIsland: () => ({ projectHelpers: () => m.helpers, projectsUi: () => m.ui }),
  flowsIsland: () => ({ projectFlows: () => m.flows }),
  overview: () => ({
    closeSessionOverview: m.closeSessionOverview,
    openSessionOverview: m.openSessionOverview,
    refreshSessionOverview: m.refreshSessionOverview,
    setOverviewPrefs: m.setOverviewPrefs,
    isSessionOverviewOpen: () => m.overview.open,
    overviewProjectScope: () => m.overview.scope,
    ensureOverviewPrefs: () => m.overview.prefs,
    overviewAppliedPrefs: () => m.overview.applied,
  }),
  overviewPanel: () => ({
    getOverviewSearch: () => m.panel.search,
    typeOverviewSearch: m.panel.typeSearch,
    showOverviewPanelIn: m.panel.showIn,
    hideOverviewPanelIn: m.panel.hideIn,
    overviewPanel: () => (m.panel.hasPanel ? { showOverviewPanelIn: m.panel.showIn } : {}),
  }),
};

export type S = { sessionId: string; projectId?: string; type?: string; archived?: boolean };
export const SESSIONS: Record<string, S> = {
  a: { sessionId: 'a', projectId: 'p' },
  b: { sessionId: 'b', projectId: 'p' },
  sh: { sessionId: 'sh', projectId: 'p', type: 'terminal' },
  d: { sessionId: 'd', projectId: 'q' },
  e: { sessionId: 'e' },
  c: { sessionId: 'c', projectId: 'p', archived: true },
};
export const P = { id: 'p', name: 'Demo' };
export const Q = { id: 'q', name: 'Other' };

export function sessionOf(id: string): S {
  const session = SESSIONS[id] as S | undefined;
  if (!session) throw new Error(`no session ${id}`);
  return session;
}

export function openSession(id: string, extra: { closed?: boolean; shadow?: boolean } = {}): void {
  const session = sessionOf(id);
  openSessions.set(id, partly<TerminalEntry>({ session, ...extra }));
  sessionMap().set(id, session);
}

/** The parts of index.html the tab reads. */
export function page(): void {
  document.body.innerHTML = `<div id="terminal-area"><div id="terminals"></div><div id="chat-view"></div>
    <div id="terminal-header-controls"><button id="command-catalog-btn"></button><button id="prompt-improver-btn"></button><button id="project-files-btn"></button><button id="terminal-stop-btn"></button></div></div>
    <div id="sidebar"></div>`;
}

export const barOf = (): HTMLElement => must(document.getElementById('sessions-bar'));
export const btn = (selector: string): HTMLButtonElement => must(barOf().querySelector<HTMLButtonElement>(selector));

type TabWorld = { modes: Map<string, string>; bar: HTMLElement | null; viewPopover: unknown; dragId: string | null; armedRow: HTMLElement | null };

function resetTab(tab: TabWorld): void {
  tab.modes.clear();
  tab.bar = null;
  tab.viewPopover = null;
  tab.dragId = null;
  tab.armedRow = null;
}

/** Every stand-in empty, the page and the tab's state as at the start. */
export function resetWorld(tab: TabWorld): void {
  page();
  for (const fn of [
    m.showSession,
    m.refreshSidebar,
    m.showContextMenu,
    m.hideAllViewers,
    m.enterWorking,
    m.showProjectOverview,
    m.placeTileDrop,
    m.placeTileSplit,
    m.tileDropTargetAt,
    m.closeSessionOverview,
    m.openSessionOverview,
    m.refreshSessionOverview,
    m.setOverviewPrefs,
    m.panel.showIn,
    m.panel.hideIn,
    m.helpers.selectedProject,
    m.helpers.projectForSession,
    m.helpers.projectTabSession,
    m.helpers.setProjectTab,
    m.helpers.sessionTitle,
    m.flows.confirmStopWork,
    m.flows.stopRunningWork,
  ])
    fn.mockReset();
  m.tileState.tree = null;
  m.overview.open = false;
  m.overview.scope = null;
  m.overview.prefs = basePrefs();
  m.overview.applied = basePrefs();
  m.panel.search = '';
  m.panel.hasPanel = true;
  m.ui.working = true;
  m.flows.runningWorkInProject = vi.fn().mockReturnValue({ sessions: [], busy: [] });
  m.helpers.selectedProject.mockReturnValue(P);
  m.helpers.projectForSession.mockImplementation((s: S | null | undefined) => (s?.projectId ? { project: s.projectId === 'p' ? P : Q } : null));
  m.helpers.sessionTitle.mockImplementation((s: S | null | undefined) => `title ${s?.sessionId}`);
  m.helpers.projectTabSession.mockReturnValue(null);
  openSessions.clear();
  sessionMap().clear();
  app.activeSessionId = null;
  Reflect.set(app, 'cachedProjectTree', null);
  resetTab(tab);
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
}
