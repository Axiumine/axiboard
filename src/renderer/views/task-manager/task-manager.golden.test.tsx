// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager (process-viewer.js, task-manager.html with
// task-manager-window.js) against its React rewrite: the same canned
// window.api and dialog answers give the same #process-viewer-body, status
// line, refresh-button state, dialogs and api calls, at load, after each
// interaction and after the refresh timers. Goldens:
// testing/golden/r1/__goldens__/task-manager-*.json, captured from the legacy
// view before it was deleted (git history has the capture), and again when the
// code graphs, the switch of the table and the cards that fill the page came.
// Run: npx vitest run src/renderer/views/task-manager/task-manager.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { test } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { app, openSessions, pendingSessions, sessionMap } from '../../app/shell/state';
import { mainWindowCalls } from './legacy';
import { must } from '../../../../testing/must';
import { golden } from '../../../../testing/golden-api';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireSessions();
wireShell();

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r1/__goldens__');
const missing: string = golden.missingDeps();
const skip = !!missing;
const TIMEOUT = 60_000;

const NOW = Date.UTC(2026, 0, 1, 15, 30);
const MB = 1024 ** 2;
const GB = 1024 ** 3;
const MIN = 60 * 1000;

const proc = (pid: number, depth: number, name: string, { rssBytes, ...extra }: { rssBytes: number } & Record<string, unknown>) => ({
  pid,
  depth,
  name,
  rssBytes,
  command: `${name} --demo`,
  cpu: depth ? (0.4 * pid) % 30 : 12.25,
  ...extra,
});

const owners = [
  {
    kind: 'session',
    id: 's1',
    runtime: 'claude',
    pid: 101,
    rssBytes: 2.5 * GB,
    cpu: 12.3,
    processCount: 3,
    found: true,
    busy: true,
    startedAt: NOW - 3 * 60 * MIN - 5 * MIN,
    projectPath: '/home/user/demo-shop',
    processes: [proc(101, 0, 'claude', { rssBytes: 1.5 * GB }), proc(102, 1, 'node', { rssBytes: 800 * MB, label: 'mcp <server>' }), proc(103, 2, 'rg', { rssBytes: 200 * MB, cpu: null })],
  },
  {
    kind: 'session',
    id: 's2',
    type: 'terminal',
    pid: 201,
    rssBytes: 1.2 * GB,
    cpu: 0,
    processCount: 1,
    found: true,
    startedAt: NOW - 30 * 1000,
    projectPath: '/home/user/blog',
    processes: [proc(201, 0, 'zsh', { rssBytes: 1.2 * GB })],
  },
  {
    kind: 'task',
    projectPath: '/home/user/demo-shop',
    label: 'npm run dev',
    pid: 301,
    rssBytes: 300 * MB,
    cpu: 55.5,
    processCount: 2,
    found: true,
    startedAt: NOW - 3 * 24 * 60 * MIN,
    processes: [proc(301, 0, 'npm', { rssBytes: 100 * MB }), proc(302, 1, 'vite', { rssBytes: 200 * MB })],
  },
  {
    kind: 'session',
    id: 's4',
    runtime: 'opencode',
    rssBytes: 0,
    cpu: null,
    processCount: 0,
    found: false,
    stopRequested: true,
    processes: [],
  },
];

const darwin = {
  platform: 'darwin',
  sampledAt: NOW - 1000,
  memoryMeasure: 'footprint',
  totalMemBytes: 16 * GB,
  usedMemBytes: 11 * GB,
  app: { rssBytes: 600 * MB, processCount: 5 },
  owners,
  disks: [
    { name: 'Macintosh HD', mount: '/', totalBytes: 500e9, freeBytes: 40e9, primary: true },
    { name: 'Backup', mount: '/Volumes/Backup', totalBytes: 1e12, freeBytes: 50e9 },
  ],
};

const projectDisk = {
  ok: true,
  measuring: false,
  measuredAt: NOW - 5 * MIN,
  totalBytes: 3.5e9,
  projects: [
    {
      id: 'p1',
      name: 'demo-shop',
      status: null,
      bytes: 3e9,
      ringBytes: 3e9,
      folders: [
        { path: '/home/user/demo-shop', name: 'demo-shop', bytes: 2e9, isRoot: true, inside: null, alsoIn: [] },
        { path: '/home/user/libs', name: 'libs', bytes: 1e9, isRoot: false, inside: null, alsoIn: ['blog'] },
        { path: '/home/user/demo-shop/vendor', name: 'vendor', bytes: null, isRoot: false, inside: 'demo-shop', alsoIn: [] },
      ],
    },
    {
      id: 'p2',
      name: 'blog',
      status: null,
      bytes: 1.5e9,
      ringBytes: 5e8,
      folders: [{ path: '/home/user/blog', name: 'blog', bytes: 5e8, isRoot: true, inside: null, alsoIn: [] }],
    },
  ],
};

const graphs = {
  ok: true,
  measuring: false,
  measuredAt: NOW - 5 * MIN,
  totalBytes: 4e9,
  error: null,
  graphs: [
    { name: 'old', path: '/home/user/demo-shop.worktrees/<old>', bytes: 3e9, state: 'gone', projectId: null, projectName: null, folder: null },
    { name: 'demo-shop', path: '/home/user/demo-shop', bytes: 1e9, state: 'project', projectId: 'p1', projectName: 'demo-shop', folder: '/home/user/demo-shop' },
  ],
};
// Elsewhere there is no codebase-memory-mcp.
const noGraphs = { ok: true, measuring: false, measuredAt: NOW, graphs: null, totalBytes: null, error: { code: 'cbm-missing', message: 'not installed' } };

const many = Array.from({ length: 70 }, (_, i) => proc(500 + i, i ? 1 : 0, i ? 'worker' : 'pwsh', { rssBytes: 10 * MB }));
const win32 = {
  platform: 'win32',
  sampledAt: NOW - 2000,
  memoryMeasure: 'working-set',
  totalMemBytes: 8 * GB,
  app: { rssBytes: 300 * MB, processCount: 4 },
  owners: [
    {
      kind: 'session',
      id: 'w1',
      runtime: 'codex',
      pid: 500,
      rssBytes: 700 * MB,
      cpu: null,
      processCount: 70,
      found: true,
      startedAt: NOW - 90 * MIN,
      projectPath: 'C:\\Users\\user\\demo',
      processes: many,
    },
  ],
  disks: [{ name: 'C:', mount: 'C:\\', totalBytes: 256e9, freeBytes: 20e9, primary: true }],
};

const projects = [
  {
    sessions: [
      { sessionId: 's1', name: 'Fix the <cart>' },
      { sessionId: 's2', aiTitle: 'Shell' },
    ],
  },
];

type Results = Record<string, unknown>;
const ok = (value: unknown) => () => Promise.resolve(value);
const fail = (message: string) => () => Promise.reject(new Error(message));

export const SCENARIOS: Record<string, { results: Results; dialogs?: { confirm?: boolean } }> = {
  empty: {
    results: {
      getProjects: ok([]),
      getProcessUsage: ok({ platform: 'linux', sampledAt: NOW, totalMemBytes: 4 * GB, usedMemBytes: GB, owners: [], disks: [] }),
      getProjectDiskUsage: ok({ ok: false }),
      getGraphUsage: ok(noGraphs),
    },
  },
  typical: {
    results: {
      getProjects: ok(projects),
      getProcessUsage: ok(darwin),
      getProjectDiskUsage: ok(projectDisk),
      getGraphUsage: ok(graphs),
      getDiskFolderChildren: ok({
        ok: true,
        entries: [
          { name: 'vendor', path: '/home/user/demo-shop/vendor', bytes: 1.5e9, isDir: true },
          { name: 'readme.md', path: '/home/user/demo-shop/readme.md', bytes: 4096, isDir: false },
        ],
        others: { count: 2, bytes: 1024 },
      }),
      killOwnedProcess: ok({ ok: true }),
      stopOwner: ok({ ok: false, error: 'It would not stop.' }),
      forceStopOwner: ok({ ok: true }),
      openInMainWindow: ok(undefined),
    },
  },
  declined: {
    results: { getProjects: ok(projects), getProcessUsage: ok(darwin), getProjectDiskUsage: ok({ ok: true, measuring: true, projects: null }), getGraphUsage: ok(noGraphs) },
    dialogs: { confirm: false },
  },
  win32: {
    results: { getProjects: fail('no projects'), getProcessUsage: ok(win32), getProjectDiskUsage: fail('busy'), getGraphUsage: ok(noGraphs) },
  },
  error: {
    results: { getProjects: ok([]), getProcessUsage: fail('ps failed'), getProjectDiskUsage: ok(null), getGraphUsage: ok(noGraphs) },
  },
};

const TOOL_WINDOW = new Set(['getWindowOnTop', 'setWindowOnTop']);

export interface View {
  document: Document;
  dialogs: unknown[];
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void };
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  dispatch(selector: string, type: string, init?: Record<string, unknown>, ctor?: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  tick(ms: number): Promise<void>;
}

export function shot(view: View) {
  return {
    html: view.html('#process-viewer-body'),
    status: view.html('#process-viewer-status'),
    spinning: must(view.document.getElementById('process-viewer-refresh')).classList.contains('spinning'),
    dialogs: view.dialogs.splice(0),
    calls: view.fake.take().filter((call) => !TOOL_WINDOW.has(call.method)),
  };
}

export async function scenario(view: View, name: string) {
  const out: Record<string, unknown> = { loaded: shot(view) };
  if (name === 'typical') {
    await view.click('.pm-expand[data-key="session:s1"]');
    out.expanded = shot(view);
    await view.click('[data-action="kill"][data-pid="102"]');
    out.killAsked = shot(view);
    await view.tick(700);
    out.afterKillRefresh = shot(view);
    await view.click('[data-action="kill"][data-pid="102"]');
    out.forceKill = shot(view);
    await view.click('.pm-name[data-key="session:s1"]');
    out.collapsed = shot(view);
    await view.click('[data-action="open"][data-key="task:/home/user/demo-shop|npm run dev"]');
    out.opened = shot(view);
    await view.click('[data-action="stop"][data-key="session:s2"]');
    out.stopped = shot(view);
    await view.click('[data-action="force"][data-key="session:s4"]');
    out.forced = shot(view);
    await view.dispatch('.pm-legend-row[data-slice^="mem:"]', 'mouseover', {}, 'MouseEvent');
    out.pointed = shot(view);
    await view.dispatch('.pm-legend-row[data-slice^="mem:"]', 'mouseout', {}, 'MouseEvent');
    out.unpointed = shot(view);
    await view.dispatch('path.pm-slice[data-slice^="disk:"]', 'focusin', {}, 'FocusEvent');
    out.focused = shot(view);
    await view.dispatch('path.pm-slice[data-slice^="disk:"]', 'focusout', {}, 'FocusEvent');
    await view.click('[data-expand]');
    out.legendOpen = shot(view);
    await view.keydown('[data-expand]', 'Enter');
    out.legendClosedByKey = shot(view);
    await view.click('.pm-legend-row[data-owner="session:s2"]');
    out.flashed = shot(view);
    await view.tick(1600);
    out.flashDone = shot(view);
    view.fake.setResult('getProjectDiskUsage', ok({ ...projectDisk, measuredAt: NOW + 3 * MIN }));
    await view.click('[data-disk-action="measure"]');
    out.measured = shot(view);
    await view.tick(3000);
    out.timer = shot(view);
    await view.click('#process-viewer-refresh');
    out.refreshButton = shot(view);
    await view.tick(20000);
    out.sessionsReloaded = shot(view);
    await view.click('.pm-views .kn-seg-btn:last-child');
    out.diskTable = shot(view);
    await view.click('.pm-merge input');
    out.merged = shot(view);
    await view.click('.pm-card-disks .pm-fill');
    await view.click('[data-expand="disk:project:p1"]');
    await view.click('.pm-legend-dir');
    out.fullDisk = shot(view);
    await view.keydown('.pm-fill', 'Escape');
    out.escaped = shot(view);
  }
  if (name === 'declined') {
    await view.click('[data-action="stop"][data-key="session:s1"]');
    await view.click('[data-action="force"][data-key="session:s4"]');
    await view.click('.pm-expand[data-key="session:s1"]');
    await view.click('[data-action="kill"][data-pid="103"]');
    out.declined = shot(view);
  }
  if (name === 'win32' || name === 'empty' || name === 'error') {
    await view.tick(6000);
    out.timer = shot(view);
  }
  if (name === 'win32') {
    await view.click('.pm-expand[data-key="session:w1"]');
    out.expanded = shot(view);
  }
  return out;
}

const reactEntry = path.join(import.meta.dirname, 'TaskManager.tsx');
for (const [name, { results, dialogs }] of Object.entries(SCENARIOS)) {
  test(`task manager React equals legacy: ${name}`, { skip: skip || !fs.existsSync(reactEntry), timeout: TIMEOUT }, async () => {
    const { renderTaskManagerWindow } = await import('./TaskManager');
    const react: View & { unmount(): Promise<void> } = await renderTaskManagerWindow(golden, { results, dialogs, time: NOW });
    const out = await scenario(react, name);
    await react.unmount();
    golden.matchGolden(`task-manager-${name}`, out, { dir: GOLDENS });
  });
}

// ---- In the main window (index.html): opened and closed over the other
// viewers, the shell's globals for the sessions, and onTaskManagerOpenOwner. ----

const MAIN_SCRIPTS = ['action-icons.js', 'icons.js', 'session-config.js', 'utils.js', 'usage-chart.js'];
const VIEWERS = ['placeholder', 'terminal-area', 'terminal-header', 'plan-viewer', 'stats-viewer', 'memory-viewer', 'jsonl-viewer', 'settings-viewer', 'process-viewer'];

/** The shell's globals as the Task Manager reads them, recording the calls into `log`. */
export function mainGlobals(log: unknown[][]) {
  const rec =
    (name: string, answer?: unknown) =>
    (...args: unknown[]) => {
      log.push([name, ...args]);
      return answer;
    };
  return {
    sessionMap: new Map([['s1', { sessionId: 's1', name: 'Fix the <cart>' }]]),
    pendingSessions: new Map([['s4', { session: { sessionId: 's4', summary: 'Pending one' } }]]),
    openSessions: new Map([['s2', {}]]),
    activePtyIds: new Set(['s1', 's2', 's4']),
    activeSessionId: 's2',
    gridViewActive: false,
    setActiveSession: rec('setActiveSession'),
    refreshSidebar: rec('refreshSidebar'),
    selectSession: rec('selectSession'),
    showSession: rec('showSession'),
    showTaskLog: rec('showTaskLog'),
    hideProjectChrome: rec('hideProjectChrome'),
    noteScreen: rec('noteScreen'),
    reopenCoveredOverview: rec('reopenCoveredOverview', false),
  };
}

/**
 * Points the Task Manager at `globals` as the main window's state (app/shell/state.ts)
 * and calls (legacy.ts's mainWindowCalls); returns what puts them back.
 */
function pointMainWindow(globals: ReturnType<typeof mainGlobals>): () => void {
  const calls = { ...mainWindowCalls };
  for (const name of Object.keys(calls)) Reflect.set(mainWindowCalls, name, Reflect.get(globals, name));
  const lets = { activePtyIds: app.activePtyIds, activeSessionId: app.activeSessionId, gridViewActive: app.gridViewActive };
  app.activePtyIds = globals.activePtyIds;
  app.activeSessionId = globals.activeSessionId;
  app.gridViewActive = globals.gridViewActive;
  const fill = <K, V>(map: Map<K, V>, from: Map<K, V>) => {
    map.clear();
    for (const [k, v] of from) map.set(k, v);
  };
  fill(sessionMap() as Map<string, unknown>, globals.sessionMap);
  fill(pendingSessions as Map<string, unknown>, globals.pendingSessions);
  fill(openSessions as Map<string, unknown>, globals.openSessions);
  return () => {
    Object.assign(mainWindowCalls, calls);
    Object.assign(app, lets);
    sessionMap().clear();
    pendingSessions.clear();
    openSessions.clear();
  };
}

interface MainView extends View {
  window: Window & typeof globalThis;
  run(fn: (win: Window & typeof globalThis) => unknown): Promise<unknown>;
  emit(method: string, ...args: unknown[]): Promise<number>;
}

function mainShot(view: MainView, log: unknown[][]) {
  const displays = Object.fromEntries(VIEWERS.map((id) => [id, view.document.getElementById(id)?.style.display ?? null]));
  return {
    ...shot(view),
    displays,
    activePtyIds: [...app.activePtyIds],
    host: log.splice(0),
  };
}

/** openProcessViewer of the page, which the island publishes on its window by name. */
function openViewer(win: object): void {
  const open: unknown = Reflect.get(win, 'openProcessViewer');
  if (typeof open !== 'function') throw new TypeError('openProcessViewer is not a function');
  Reflect.apply(open, undefined, []);
}

export async function mainScenario(view: MainView, log: unknown[][]) {
  const out: Record<string, unknown> = { loaded: mainShot(view, log) };
  await view.run(openViewer);
  out.opened = mainShot(view, log);
  await view.click('[data-action="stop"][data-key="session:s2"]');
  out.stopped = mainShot(view, log);
  await view.click('[data-action="force"][data-key="session:s4"]');
  out.forced = mainShot(view, log);
  await view.click('[data-action="open"][data-key="session:s1"]');
  await view.click('[data-action="open"][data-key="task:/home/user/demo-shop|npm run dev"]');
  out.opened2 = mainShot(view, log);
  await view.emit('onTaskManagerOpenOwner', { kind: 'session', id: 's2' });
  await view.emit('onTaskManagerOpenOwner', { kind: 'session', id: 'gone' });
  out.emitted = mainShot(view, log);
  await view.tick(3000);
  out.timer = mainShot(view, log);
  await view.click('#process-viewer-close');
  out.closed = mainShot(view, log);
  await view.tick(10000);
  out.closedTimer = mainShot(view, log);
  app.gridViewActive = true;
  app.activeSessionId = null;
  await view.run(openViewer);
  await view.click('#process-viewer-close');
  out.closedOnGrid = mainShot(view, log);
  return out;
}

const mainResults = { ...must(SCENARIOS.typical).results, stopOwner: ok({ ok: true }) };

test('task manager React equals legacy: main window', { skip: skip || !fs.existsSync(path.join(import.meta.dirname, 'ProcessViewer.tsx')), timeout: TIMEOUT }, async () => {
  const log: unknown[][] = [];
  const { renderProcessViewer } = await import('../../../../testing/page-names/views/task-manager/ProcessViewer');
  const react: MainView & { unmount(): Promise<void> } = await renderProcessViewer(golden, {
    page: 'index',
    scripts: MAIN_SCRIPTS,
    results: mainResults,
    time: NOW,
  });
  const restore = pointMainWindow(mainGlobals(log));
  const out = await mainScenario(react, log).finally(restore);
  await react.unmount();
  golden.matchGolden('task-manager-main', out, { dir: GOLDENS });
});
