// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The world the tile view's tests run in: stand-ins for what tile-view.ts calls in the shell (recorded, with the answers a
// test changes), a page with the terminal area, the open sessions, and a ResizeObserver and a frame queue a test drives.
// (It never imports tile-view itself: the mocks are made while tile-view loads.) Each test file mocks the modules with `vi.mock(path, async () => (await import('./tile-view.scenarios')).modules[path])`.
import type { Terminal } from '@xterm/xterm';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { partly } from '../../../../testing/stand-in';
import type { KeyBinding } from '../../app/keymap/keymap';
import { app, ideLostSessions, openSessions, sessionBusyState, sessionMap } from '../../app/shell/state';
import { setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/window-mode';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import type { MenuEntry, MenuPosition } from '../../ui/menu-model';
import type { SplitMenuItem, SplitSourceSession } from '../split/session-split';
import type * as TileView from './tile-view';

export interface FakeEntry {
  element: HTMLElement;
  terminal: Terminal & { focus: Mock<() => void>; scrollToBottom: Mock<() => void> };
  session?: SplitSourceSession;
  shadow?: boolean;
}

/** The terminal entry `drawn` made for a session. */
export function entryOf(all: Record<string, FakeEntry>, id: string): FakeEntry {
  const found = all[id] as FakeEntry | undefined;
  if (!found) throw new Error(`no entry ${id}`);
  return found;
}

/** Presses the first item of the menu shown last. */
export function pickFirst(): void {
  const item = fns.showContextMenu.mock.calls.at(-1)?.[0][0];
  if (item) item.onClick?.();
}

/** What the shell, the menus and the other views answer, and what they were asked. */
export const fns = {
  rekeyLaunchSpec: vi.fn<(oldId: string, newId: string) => void>(),
  splitKindItems: vi.fn<(session: unknown, start: (kind: unknown) => unknown) => SplitMenuItem[]>(),
  splitSession: vi.fn<(id: string, options?: unknown) => unknown>(),
  clearNotifications: vi.fn<(id: string) => void>(),
  setActiveSession: vi.fn<(id: string | null) => void>(),
  openSession: vi.fn<(session: unknown) => Promise<unknown>>(),
  showTerminalHeader: vi.fn<(session: unknown) => Promise<unknown>>(),
  confirmAndStopSession: vi.fn<(id: string) => Promise<unknown>>(),
  isAtBottom: vi.fn<(terminal: unknown) => boolean>(),
  fitAndScroll: vi.fn<(entry: unknown) => void>(),
  platformIsMac: vi.fn<() => boolean>(),
  safeFit: vi.fn<(entry: unknown) => void>(),
  showSession: vi.fn<(id: string) => void>(),
  showContextMenu: vi.fn<(items: readonly MenuEntry[], position?: MenuPosition) => void>(),
  closeCommandPalette: vi.fn<() => void>(),
  commandPaletteOpenAt: vi.fn<(anchor: Element) => boolean>(),
  openCommandPalette: vi.fn<(options: unknown) => void>(),
  openPromptImprover: vi.fn<(options: unknown) => void>(),
  sessionCanImprove: vi.fn<(session: unknown) => boolean>(),
  sessionHasCommandCatalog: vi.fn<(session: unknown) => boolean>(),
  sessionMenuItems: vi.fn<(session: unknown) => SplitMenuItem[]>(),
  refreshProjectDrawers: vi.fn<() => void>(),
  isSessionOverviewOpen: vi.fn<() => boolean>(),
  popOutSession: vi.fn<(id: string) => void>(),
  showSessionWindow: vi.fn<(id: string) => Promise<unknown>>(),
  refreshSessionsBar: vi.fn<() => void>(),
  sessionsTabUnavailable: vi.fn<() => boolean>(),
  startSessionDrag: vi.fn<(event: unknown, id: unknown) => void>(),
  toggleProjectBrowser: vi.fn<() => void>(),
  activeTaskView: vi.fn<() => unknown>(),
  registerKeys: vi.fn<(binding: KeyBinding) => () => void>(),
  gpuTouch: vi.fn<(id: string) => void>(),
  sessionTitle: vi.fn<(session: SplitSourceSession) => string>(),
  projectForSession: vi.fn<(session: unknown) => { project: unknown } | null>(),
  rememberProjectSession: vi.fn<(project: unknown, id: string) => void>(),
  saveProjectsUi: vi.fn<() => void>(),
};

/** What file-panel.ts holds that the panes read. */
export const filePanel = { currentPanel: { sessionId: null as string | null }, state: new Map<string, { mcpActive?: boolean; explorerVisible?: boolean }>() };
/** What the project helpers have of the functions the panes call (a test removes one to see the page without it). */
export const helperTable: Record<string, unknown> = {};
/** The page's WebGL budget; a test sets it to undefined for a page without one. */
export const gpu = { budget: { touch: fns.gpuTouch } as { touch(id: string): void } | undefined };

/** The module of each path tile-view.ts imports from, as the tests mock it. */
export const modules: Record<string, Record<string, unknown>> = {
  '../split/launch-specs': { rekeyLaunchSpec: fns.rekeyLaunchSpec },
  '../split/session-split': { splitKindItems: fns.splitKindItems, splitSession: fns.splitSession },
  '../../app/shell/activity': { clearNotifications: fns.clearNotifications },
  '../../app/shell/core': { setActiveSession: fns.setActiveSession },
  '../../app/shell/open-session': { openSession: fns.openSession, showTerminalHeader: fns.showTerminalHeader },
  '../../app/shell/running': { confirmAndStopSession: fns.confirmAndStopSession },
  '../../terminal/terminal-manager': { isAtBottom: fns.isAtBottom, fitAndScroll: fns.fitAndScroll, platformIsMac: fns.platformIsMac, safeFit: fns.safeFit, showSession: fns.showSession },
  '../../ui/context-menu': { showContextMenu: fns.showContextMenu },
  '../commands/page-calls': {
    closeCommandPalette: fns.closeCommandPalette,
    commandPaletteOpenAt: fns.commandPaletteOpenAt,
    openCommandPalette: fns.openCommandPalette,
    openPromptImprover: fns.openPromptImprover,
    sessionCanImprove: fns.sessionCanImprove,
    sessionHasCommandCatalog: fns.sessionHasCommandCatalog,
  },
  '../projects/helpers-island': { projectHelpers: () => helperTable },
  '../projects/menus-items': { sessionMenuItems: fns.sessionMenuItems },
  '../projects/drawers-render': { refreshProjectDrawers: fns.refreshProjectDrawers },
  '../overview/overview': { isSessionOverviewOpen: fns.isSessionOverviewOpen },
  '../session-window/host': { popOutSession: fns.popOutSession, showSessionWindow: fns.showSessionWindow },
  '../sessions-tab/sessions-tab': { refreshSessionsBar: fns.refreshSessionsBar, sessionsTabUnavailable: fns.sessionsTabUnavailable, startSessionDrag: fns.startSessionDrag },
  '../files/file-panel': { currentPanel: filePanel.currentPanel, getFilePanelState: () => filePanel.state, toggleProjectBrowser: fns.toggleProjectBrowser },
  '../task-runner/task-runner': { activeTaskView: fns.activeTaskView },
  '../../terminal/terminal-gpu': { pageGpu: () => gpu.budget },
  '../../app/keymap/keymap': { registerKeys: fns.registerKeys },
};

const SKELETON = `<div id="terminal-area"><div id="terminals"></div></div>
  <div id="terminal-header"><span id="terminal-header-id"></span><div id="terminal-header-controls"><button id="terminal-stop-btn"></button></div></div>`;

/** The observers of the panes, and the frames asked for, which a test runs when it wants. */
export const observers: { callback: ResizeObserverCallback; target: Element | null; disconnected: boolean }[] = [];
export const frames: (() => void)[] = [];

class FakeResizeObserver {
  private readonly record: { callback: ResizeObserverCallback; target: Element | null; disconnected: boolean };
  constructor(callback: ResizeObserverCallback) {
    this.record = { callback, target: null, disconnected: false };
    observers.push(this.record);
  }
  observe(target: Element): void {
    this.record.target = target;
  }
  unobserve(): void {
    /* nothing watched alone */
  }
  disconnect(): void {
    this.record.disconnected = true;
  }
}

/** Runs the frames asked for so far. */
export function runFrames(): void {
  for (const frame of frames.splice(0)) frame();
}

/** Tells the observer of `target` its box is now `width` x `height`. */
export function resizeTo(target: Element, width: number, height: number): void {
  const record = observers.find((observer) => observer.target === target);
  if (!record) throw new Error('no observer on the target');
  const contentRect = partly<DOMRectReadOnly>({ width, height });
  record.callback([partly<ResizeObserverEntry>({ contentRect })], partly<ResizeObserver>({}));
}

/** A session of the app: a row of sessionMap, a terminal in #terminals when `open`, running when `running`. */
export function addSession(id: string, options: { open?: boolean; running?: boolean; visible?: boolean; archived?: boolean; row?: boolean; shadow?: boolean } = {}): FakeEntry {
  const chosen = { open: true, visible: false, archived: false, row: true, ...options };
  const session: SplitSourceSession = { sessionId: id, name: `Session ${id}`, ...(chosen.archived ? { archived: 1 } : {}) };
  if (chosen.row) sessionMap().set(id, session);
  const element = document.createElement('div');
  element.className = `terminal-container${chosen.visible ? ' visible' : ''}`;
  element.dataset.session = id;
  const terminal = partly<FakeEntry['terminal']>({ focus: vi.fn(), scrollToBottom: vi.fn() });
  const entry: FakeEntry = { element, terminal, session, shadow: chosen.shadow ?? false };
  if (chosen.open) {
    document.getElementById('terminals')?.append(element);
    openSessions.set(id, partly<TerminalEntry>(entry));
  }
  if (options.running ?? chosen.open) app.activePtyIds.add(id);
  return entry;
}

/** A clean page and state for a test: the shell's tables, the tile view's state and every stand-in. */
export function resetWorld(view: Pick<typeof TileView, 'tileState' | 'tileViewPageVariables' | 'unmountTileView'>): void {
  const { tileState, tileViewPageVariables, unmountTileView } = view;
  unmountTileView();
  document.body.replaceChildren(...new DOMParser().parseFromString(SKELETON, 'text/html').body.children);
  Object.assign(tileState, { scope: 'main', headerSplit: null, headerPopOut: null, headerMore: null });
  tileState.rekeys.clear();
  tileViewPageVariables.tileStoreInstance.set(null);
  openSessions.clear();
  sessionMap().clear();
  sessionBusyState.clear();
  ideLostSessions.clear();
  app.activePtyIds = new Set();
  app.activeSessionId = null;
  app.gridViewActive = false;
  localStorage.clear();
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  filePanel.currentPanel.sessionId = null;
  filePanel.state.clear();
  for (const key of Object.keys(helperTable)) Reflect.deleteProperty(helperTable, key);
  Object.assign(helperTable, {
    sessionTitle: fns.sessionTitle,
    projectForSession: fns.projectForSession,
    rememberProjectSession: fns.rememberProjectSession,
    saveProjectsUi: fns.saveProjectsUi,
  });
  gpu.budget = { touch: fns.gpuTouch };
  observers.length = 0;
  frames.length = 0;
  for (const fn of Object.values(fns)) fn.mockReset();
  fns.setActiveSession.mockImplementation((id) => {
    app.activeSessionId = id;
  });
  fns.splitKindItems.mockReturnValue([]);
  fns.openSession.mockResolvedValue(undefined);
  fns.showTerminalHeader.mockResolvedValue(undefined);
  fns.confirmAndStopSession.mockResolvedValue(undefined);
  fns.showSessionWindow.mockResolvedValue(undefined);
  fns.isAtBottom.mockReturnValue(true);
  fns.sessionCanImprove.mockReturnValue(true);
  fns.sessionHasCommandCatalog.mockReturnValue(true);
  fns.sessionMenuItems.mockReturnValue([{ label: 'Menu item' }]);
  fns.sessionTitle.mockImplementation((session) => `Title ${session.sessionId}`);
  fns.registerKeys.mockReturnValue(() => undefined);
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback));
}
