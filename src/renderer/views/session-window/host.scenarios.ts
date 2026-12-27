// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The neighbours of host.ts as stand-ins, shared by the test files that drive it (each file mocks the modules with these
// factories: `vi.mock(path, async () => (await import('./host.scenarios')).factories.name())`).
import { vi } from 'vitest';
import { app, openSessions, sessionMap } from '../../app/shell/state';
import { setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/window-mode';
import type * as Host from './host';
import { partly, unchecked } from '../../../../testing/stand-in';
import { must } from '../../../../testing/must';

export const stubs = {
  launchNewSession: vi.fn(),
  openRawTerminalSession: vi.fn(),
  tellStartFailed: vi.fn(),
  tellTerminalFailed: vi.fn(),
  loadProjects: vi.fn(),
  gpuHold: vi.fn(),
  gpu: { current: null as null | { hold: ReturnType<typeof vi.fn> } },
  createTerminalEntry: vi.fn(),
  safeFit: vi.fn(),
  terminalWriteBuffers: new Map<string, { timerId: number; rafId: number }>(),
  setSessionMcpActive: vi.fn(),
  overviewDock: vi.fn(),
  saveOverviewDock: vi.fn(),
  isSessionOverviewOpen: vi.fn(),
  refreshSessionOverview: vi.fn(),
  newTileLayoutId: vi.fn(),
  refreshTileHeaderButtons: vi.fn(),
  refreshTileView: vi.fn(),
  syncTileLayout: vi.fn(),
  tileState: { tree: null as unknown },
  tileViewState: vi.fn(),
  graftTile: vi.fn(),
  tileStore: vi.fn(),
  dropStaleWindowLayouts: vi.fn(),
  endTerminalReplay: vi.fn(),
  holdTerminalReplies: vi.fn(),
  muteTerminalInput: vi.fn(),
  rememberSessionRekey: vi.fn(),
};

export const factories = {
  openSession: () => ({ launchNewSession: stubs.launchNewSession }),
  sessionLaunch: () => ({ openRawTerminalSession: stubs.openRawTerminalSession, tellStartFailed: stubs.tellStartFailed, tellTerminalFailed: stubs.tellTerminalFailed }),
  projects: () => ({ loadProjects: stubs.loadProjects }),
  terminalGpu: () => ({ pageGpu: () => stubs.gpu.current }),
  terminalManager: () => ({ createTerminalEntry: stubs.createTerminalEntry, safeFit: stubs.safeFit, terminalWriteBuffers: stubs.terminalWriteBuffers }),
  filePanel: () => ({ setSessionMcpActive: stubs.setSessionMcpActive }),
  dock: () => ({ overviewDock: stubs.overviewDock, saveOverviewDock: stubs.saveOverviewDock }),
  overview: () => ({ isSessionOverviewOpen: stubs.isSessionOverviewOpen, refreshSessionOverview: stubs.refreshSessionOverview }),
  tileView: () => ({
    newTileLayoutId: stubs.newTileLayoutId,
    refreshTileHeaderButtons: stubs.refreshTileHeaderButtons,
    refreshTileView: stubs.refreshTileView,
    syncTileLayout: stubs.syncTileLayout,
    tileCurrentId: (id: string) => `cur:${id}`,
    get tileState() {
      return stubs.tileState;
    },
    tileViewState: stubs.tileViewState,
  }),
  sessionWindow: () => ({
    dropStaleWindowLayouts: stubs.dropStaleWindowLayouts,
    endTerminalReplay: stubs.endTerminalReplay,
    holdTerminalReplies: stubs.holdTerminalReplies,
    muteTerminalInput: stubs.muteTerminalInput,
    rememberSessionRekey: stubs.rememberSessionRekey,
  }),
};

export type Fn = ReturnType<typeof vi.fn>;
export type HostApi = Record<'openSessionWindow' | 'focusSessionWindow' | 'closeSessionWindow' | 'openTerminal' | 'resizeTerminal' | 'moveSessionToWindow', Fn> & Record<string, Fn | undefined>;
const w = {
  get api(): HostApi | undefined {
    return unchecked<HostApi | undefined>(Reflect.get(window, 'api'));
  },
  set api(value: HostApi | undefined) {
    Reflect.set(window, 'api', value);
  },
};
export const api = (): HostApi => must(w.api);
export type HostEntry = Parameters<typeof Host.markPoppedOut>[0];

export function terminal(extra: Record<string, unknown> = {}) {
  return { reset: vi.fn(), resize: vi.fn(), write: vi.fn(), cols: 80, rows: 24, options: {}, textarea: document.createElement('textarea'), ...extra };
}

type FakeEntry = HostEntry & { terminal: ReturnType<typeof terminal> };

export function entry(id: string, extra: Record<string, unknown> = {}): FakeEntry {
  const element = document.createElement('div');
  document.body.appendChild(element);
  return { session: { sessionId: id }, element, terminal: terminal(), fitAddon: partly<HostEntry['fitAddon']>({}), ...extra };
}

/** Every stand-in empty, the page and its api as at the start. */
export function resetHostWorld(): void {
  for (const fn of Object.values(stubs)) if (typeof fn === 'function') (fn as Fn).mockReset();
  stubs.terminalWriteBuffers.clear();
  stubs.gpu.current = { hold: stubs.gpuHold };
  stubs.tileState.tree = null;
  stubs.tileViewState.mockReturnValue({ tileState: stubs.tileState, tileStore: stubs.tileStore, graftTile: stubs.graftTile });
  openSessions.clear();
  sessionMap().clear();
  app.activePtyIds = new Set<string>();
  app.activeSessionId = null;
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  document.body.innerHTML = '';
  w.api = {
    openSessionWindow: vi.fn().mockResolvedValue(true),
    focusSessionWindow: vi.fn().mockResolvedValue(true),
    closeSessionWindow: vi.fn().mockResolvedValue(true),
    openTerminal: vi.fn().mockResolvedValue({ ok: true }),
    resizeTerminal: vi.fn(),
    moveSessionToWindow: vi.fn().mockResolvedValue(undefined),
  };
}
