// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the Task Manager's controller share: stand-ins for the page it reads, the owners it lists and a controller over them.
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import * as UsageChart from '../../../../shared/src/usage-chart';
import type { GraphState, GraphUsage, GraphsDeleted } from '../../../../shared/src/graph-groups';
import type { LegacyGlobals, MainWindowGlobals } from './legacy';
import type { Owner, Proc, ProcessUsage, ProjectDisk, SessionInfo, TaskManagerHost } from './types';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

export const GB = 1024 ** 3;
export const MB = 1024 ** 2;

interface PageStandIns {
  /** What the next question is answered. */
  confirm: boolean;
  confirmOnTarget: ReturnType<typeof vi.fn<(message?: string) => boolean>>;
  alertOnTarget: ReturnType<typeof vi.fn<(message?: unknown) => void>>;
  globals: {
    hideProjectChrome: ReturnType<typeof vi.fn<() => void>>;
    noteScreen: ReturnType<typeof vi.fn<() => void>>;
    reopenCoveredOverview: ReturnType<typeof vi.fn<() => boolean>>;
    activeSessionId: string | null;
    openSessions: Map<string, unknown>;
    gridViewActive: boolean;
  };
}

/** What the page gives the controller, as one object the tests change. */
export const page: PageStandIns = {
  confirm: true,
  confirmOnTarget: vi.fn<(message?: string) => boolean>(() => page.confirm),
  alertOnTarget: vi.fn<(message?: unknown) => void>(),
  globals: {
    hideProjectChrome: vi.fn<() => void>(),
    noteScreen: vi.fn<() => void>(),
    reopenCoveredOverview: vi.fn<() => boolean>(() => false),
    activeSessionId: null,
    openSessions: new Map(),
    gridViewActive: false,
  },
};

/** The module's own stand-ins for ./legacy and the overlay helpers. */
export const legacyModule = {
  legacy: (): LegacyGlobals => ({
    UsageChart,
    ICONS: { terminal: () => '<svg></svg>' },
    LAUNCH_CLIS: ['claude', 'codex', 'opencode'],
    harnessLabel: (id: string) => ({ claude: 'Claude', codex: 'Codex', opencode: 'OpenCode' })[id] ?? id,
    harnessIcon: () => '<svg></svg>',
    cliIconClass: () => '',
    cleanDisplayName: (name) => (name ?? '').replaceAll('<b>', '').replaceAll('</b>', '').trim(),
    shortProjectPath: (path) => path,
  }),
  appGlobals: () => partly<MainWindowGlobals>(page.globals),
};

export const overlayModule = {
  confirmOnTarget: (message?: string) => page.confirmOnTarget(message),
  alertOnTarget: (message?: unknown) => {
    page.alertOnTarget(message);
  },
};

export const proc = (pid: number, extra: Partial<Proc> = {}): Proc => ({ pid, depth: 0, name: `proc${pid}`, rssBytes: 10 * MB, ...extra });

export const sessionOwner = (id: string, extra: Partial<Owner> = {}): Owner => ({
  kind: 'session',
  id,
  rssBytes: 100 * MB,
  processCount: 2,
  processes: [proc(100, { label: 'node' }), proc(101)],
  ...extra,
});

export const taskOwner = (projectPath: string, label: string, extra: Partial<Owner> = {}): Owner => ({
  kind: 'task',
  id: '',
  projectPath,
  label,
  rssBytes: 50 * MB,
  processCount: 1,
  processes: [proc(200)],
  ...extra,
});

export function usage(owners: Owner[] = [sessionOwner('s1')], extra: Partial<ProcessUsage> = {}): ProcessUsage {
  return {
    platform: 'linux',
    sampledAt: Date.UTC(2026, 0, 1, 12, 0, 0),
    totalMemBytes: 16 * GB,
    usedMemBytes: 8 * GB,
    app: { rssBytes: 200 * MB },
    owners,
    disks: [{ name: 'Root', mount: '/', totalBytes: 500e9, freeBytes: 200e9, primary: true }],
    ...extra,
  };
}

/** A measurement without a key it would otherwise have (an older answer, or a computer that reports none). */
export function usageWithout(keys: ('usedMemBytes' | 'disks')[], owners: Owner[] = [sessionOwner('s1')], extra: Partial<ProcessUsage> = {}): ProcessUsage {
  const data = usage(owners, extra);
  if (keys.includes('usedMemBytes')) delete data.usedMemBytes;
  if (keys.includes('disks')) delete data.disks;
  return data;
}

/** The item `index` of a list, which the test knows is there. */
export function at<T>(list: readonly T[], index: number): T {
  const found = list.at(index);
  if (found === undefined) throw new Error(`nothing at ${index} of ${list.length}`);
  return found;
}

export function hostOf(sessions: Record<string, SessionInfo> = {}, standalone = false): TaskManagerHost & { calls: Record<string, ReturnType<typeof vi.fn>> } {
  const calls = { openOwner: vi.fn(), stopRequested: vi.fn(), stopped: vi.fn(), forceStopped: vi.fn() };
  return { standalone, sessionFor: (id) => sessions[id] ?? null, ...calls, calls };
}

export const diskUsage = vi.fn<(again?: boolean) => Promise<ProjectDisk | null>>();

/** The answer of get-graph-usage before the graphs were measured. */
export const noGraphs: GraphUsage = { ok: true, measuring: false, measuredAt: null, graphs: null, totalBytes: null, error: null };

/** window.api as the tests stand it up: getProjectDiskUsage can be taken away (an older preload has none). */
interface TestApi {
  getProcessUsage: Mock<() => Promise<ProcessUsage>>;
  getProjectDiskUsage?: typeof diskUsage;
  getDiskFolderChildren: Mock<typeof window.api.getDiskFolderChildren>;
  getGraphUsage: Mock<(force: boolean) => Promise<GraphUsage>>;
  deleteGraphs: Mock<(state: GraphState, names: string[]) => Promise<GraphsDeleted>>;
  reindexGraph: Mock<(name: string) => Promise<{ ok: boolean; error?: string }>>;
  stopOwner: Mock<(ref: unknown) => Promise<{ ok?: boolean; error?: string } | null>>;
  forceStopOwner: Mock<(ref: unknown) => Promise<{ ok?: boolean; error?: string } | null>>;
  killOwnedProcess: Mock<(ref: unknown, pid: number, force: boolean) => Promise<{ ok?: boolean; error?: string } | null>>;
}

export const api: TestApi = {
  getProcessUsage: vi.fn<() => Promise<ProcessUsage>>(),
  getProjectDiskUsage: diskUsage,
  getDiskFolderChildren: vi.fn<typeof window.api.getDiskFolderChildren>(),
  getGraphUsage: vi.fn<(force: boolean) => Promise<GraphUsage>>(),
  deleteGraphs: vi.fn<(state: GraphState, names: string[]) => Promise<GraphsDeleted>>(),
  reindexGraph: vi.fn<(name: string) => Promise<{ ok: boolean; error?: string }>>(),
  stopOwner: vi.fn<(ref: unknown) => Promise<{ ok?: boolean; error?: string } | null>>(),
  forceStopOwner: vi.fn<(ref: unknown) => Promise<{ ok?: boolean; error?: string } | null>>(),
  killOwnedProcess: vi.fn<(ref: unknown, pid: number, force: boolean) => Promise<{ ok?: boolean; error?: string } | null>>(),
};

/** Every stand-in back to its first answer, and a page with the viewer's elements. */
export function resetTaskManagerPage(): void {
  vi.clearAllMocks();
  page.confirm = true;
  page.globals.reopenCoveredOverview.mockReturnValue(false);
  page.globals.activeSessionId = null;
  page.globals.openSessions = new Map();
  page.globals.gridViewActive = false;
  api.getProcessUsage.mockImplementation(() => Promise.resolve(usage()));
  api.getProjectDiskUsage = diskUsage;
  diskUsage.mockImplementation(() => Promise.resolve(null));
  api.getDiskFolderChildren.mockImplementation(() => Promise.resolve({ ok: true, entries: [], others: { count: 0, bytes: 0 } }));
  api.getGraphUsage.mockImplementation(() => Promise.resolve(noGraphs));
  api.deleteGraphs.mockImplementation(() => Promise.resolve({ ok: true, deleted: [], freedBytes: 0, failed: [], skipped: [] }));
  api.reindexGraph.mockImplementation(() => Promise.resolve({ ok: true }));
  api.stopOwner.mockImplementation(() => Promise.resolve({ ok: true }));
  api.forceStopOwner.mockImplementation(() => Promise.resolve({ ok: true }));
  api.killOwnedProcess.mockImplementation(() => Promise.resolve({ ok: true }));
  window.api = partly<typeof window.api>(api);
  document.body.innerHTML = `
    <div id="placeholder" style="display: none"></div><div id="terminal-area" style="display: none"></div>
    <div id="terminal-header" style="display: none"></div><div id="plan-viewer"></div><div id="stats-viewer"></div>
    <div id="memory-viewer"></div><div id="jsonl-viewer"></div><div id="settings-viewer"></div>
    <div id="process-viewer" style="display: none"></div><span id="pm-status"></span><button id="pm-refresh"></button>`;
}

export const byId = (id: string): HTMLElement => must(document.getElementById(id));

/** The elements of the page's viewer, as the controller is given them. */
export const viewerElements = () => ({ viewer: byId('process-viewer'), status: byId('pm-status'), refresh: byId('pm-refresh') });
