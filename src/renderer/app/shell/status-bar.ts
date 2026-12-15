// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The status bar: the default counts, RAM and disk (and the memory each live
// session uses on its row), the activity text main sends, the auto-update
// status and toast, the quota gauges, and the two initialisers that end the
// page's boot (the file panel, the command catalog).
//
// Was legacy app.js lines 1719-1985 (R22a). app.js's state (the caches,
// sessionMemoryById, the status bar elements, the window's mode) is state.ts's;
// the other modules' functions are imported (R23c). openProcessViewer is the
// Task Manager's (processViewerMain()), initCommandCatalog and
// initPromptImprover the command palette's and the prompt improver's
// (commandsMain(), improverMain(): none in a window without them).
import { createElement } from 'react';
import { mountIsland } from '../mount';
import { every } from './scheduler';
import type { AppProject, AppProjectTree } from './state';
import { queryInPage, queryAllInPage } from '../../views/sidebar/page-lookups';
import { refreshSidebarCounts } from '../../views/sidebar/sidebar-counts';
import { setTabFigure } from '../../views/sidebar/tab-figures';
import {
  StatusBar, UpdateToast, shortQuotaLabel, updateStatusBar, updateToastView,
  type QuotaGroupView, type QuotaRow,
} from './StatusBar';
import { RESOURCE_STATUS_MS, app, el, projectWindow, sessionWindow } from './state';
import { loadProjects } from './projects';
import { initFilePanel } from '../../views/files/file-panel';
import { claudeAccounts, loadClaudeAccounts, sessionInFront, severalAccounts } from '../../state/claude-accounts';
import type { ClaudeAccountsAnswer } from '../../state/claude-accounts';
import { ramShare } from '../../../../shared/src/icon-figure';
import * as UsageChart from '../../../../shared/src/usage-chart';
import { processViewerMain } from '../../views/task-manager/island';
import { commandsMain } from '../../views/commands/CommandPalette';
import { improverMain } from '../../views/prompt-improver/PromptImproverMain';


/** The Task Manager tab's opener (the page's openProcessViewer, with the sidebar's reveal); a missing viewer throws as a call of an undefined name. */
function openProcessViewer(): void {
  const viewer = processViewerMain();
  if (!viewer) throw new TypeError('openProcessViewer is not a function');
  viewer.open();
}

type Rec = Record<string, unknown>;

/** What the usage API gives for one CLI (the fields the gauge reads). */
interface QuotaUsage {
  limits?: QuotaRow[];
  session?: number;
  sessionReset?: string;
  _error?: boolean;
  _rateLimited?: boolean;
  message?: string;
}

/** The data of an auto-updater event (the fields the handler reads). */
interface UpdaterData {
  version: string;
  percent: number;
  releaseName?: string;
}


// Status bar
let activityTimer: ReturnType<typeof setTimeout> | null = null;

export function renderDefaultStatus(): void {
  const totalSessions = app.cachedAllProjects.reduce((n, p) => n + p.sessions.length, 0);
  const totalProjects = app.cachedAllProjects.length;
  const running = app.activePtyIds.size;
  const parts: string[] = [];
  if (running > 0) parts.push(`${running} running`);
  parts.push(`${totalSessions} sessions`);
  parts.push(`${totalProjects} folders`);
  const projectCount = (app.cachedProjectTreeAll?.projects || []).filter(p => p.status === 'active').length;
  if (projectCount > 0) parts.push(`${projectCount} project${projectCount === 1 ? '' : 's'}`);
  updateStatusBar({ info: parts.join(' \u00b7 ') });
  setTabFigure('projects', projectCount);
}

// RAM and disk after the counts: what Axiboard and its sessions use / what
// is in use on the computer / what is installed, then the main disk's used /
// size. The Task Manager's own measurement (cached in main), every 15 s while
// the window is visible; a click opens the Task Manager.
// (statusBarResources and RESOURCE_STATUS_MS are state.ts's: an element key and a constant.)

// --- What each live session uses, on its row ---
// From the same measurement: the memory of every process a live session
// started, under its star and archive button (sidebar.js, projects-view.js
// buildSessionRow), amber from 1 GB and red from 2 GB as in the Task
// Manager. A session with nothing running shows nothing.
// (sessionMemoryById is state.ts's: app.sessionMemoryById.)

/** A row's memory figure, empty until the next measurement fills it. */
export function sessionMemoryElement(sessionId: string): HTMLSpanElement {
  // R22a: becomes React in the next step.
  const el = document.createElement('span');
  el.className = 'session-ram';
  el.dataset.sessionId = sessionId;
  el.hidden = true;
  return el;
}

/** Show the last measurement in `el`; its parent knows whether to make room for it (has-ram). */
export function paintSessionMemory(el: HTMLElement): void {
  const bytes = app.sessionMemoryById.get(el.dataset.sessionId as string) as unknown as number;
  const shown = Number.isFinite(bytes) && bytes > 0;
  el.hidden = !shown;
  el.parentElement?.classList.toggle('has-ram', shown);
  if (!shown) {
    el.textContent = '';
    el.removeAttribute('title');
    return;
  }
  const text = UsageChart.formatBytes(bytes);
  el.className = `session-ram session-ram--${UsageChart.memoryLevel(bytes)}`;
  el.textContent = text;
  el.title = `Memory used by this session's processes: ${text}`;
}

export async function refreshResourceStatus(): Promise<void> {
  if (document.hidden) return;
  // A project's window shows session rows too, but no status bar.
  const showStatus = !!el('statusBarResources') && !projectWindow() && !sessionWindow();
  // The sidebar's plans and opened files, counted at the same pace.
  if (showStatus) void refreshSidebarCounts();
  try {
    const usage = await window.api.getProcessUsage();
    app.sessionMemoryById = UsageChart.sessionMemory(usage as Parameters<typeof UsageChart.sessionMemory>[0]) as unknown as typeof app.sessionMemoryById;
    queryAllInPage('.session-ram[data-session-id]').forEach((el) => paintSessionMemory(el as HTMLElement));
    if (!showStatus) return;
    const status = UsageChart.resourceStatus(usage as Parameters<typeof UsageChart.resourceStatus>[0]);
    setTabFigure('tasks', ramShare(usage as Parameters<typeof ramShare>[0]));
    // Each part in amber or red when it gets close to its limit.
    const parts = [[status.ram, status.ramLevel], [status.disk, status.diskLevel]].filter(([text]) => text);
    updateStatusBar({
      resources: {
        parts: parts.map(([text, level]) => ({ text, level })),
        title: status.title ? `${status.title}\nClick to open the Task Manager` : 'Open the Task Manager',
      },
    });
  } catch {}
}

// --- Auto-update status + toast ---
let updaterStatusTimer: ReturnType<typeof setTimeout> | null = null;
export function setUpdaterStatus(text: string, duration?: number): void {
  if (updaterStatusTimer) clearTimeout(updaterStatusTimer);
  updateStatusBar({ updater: text });
  if (duration) {
    updaterStatusTimer = setTimeout(() => { updateStatusBar({ updater: '' }); }, duration);
  }
}
const updaterHandler = (type: unknown, payload: unknown): void => {
  const data = payload as UpdaterData;
  switch (type) {
    case 'checking':
      setUpdaterStatus('Checking for updates…');
      break;
    case 'update-available':
      setUpdaterStatus(`Downloading v${data.version}…`);
      break;
    case 'update-not-available':
      setUpdaterStatus('Up to date', 3000);
      break;
    case 'download-progress':
      setUpdaterStatus(`Updating… ${Math.round(data.percent)}%`);
      break;
    case 'update-downloaded': {
      setUpdaterStatus(`v${data.version} ready — restart to update`);
      const dismissed = localStorage.getItem('update-dismissed');
      if (dismissed === data.version) return;
      // The toast (StatusBar.tsx UpdateToast): the version, the release's name when it says more, Restart and Later.
      updateToastView.set({ version: data.version, releaseName: data.releaseName, shown: true });
      break;
    }
    case 'error':
      setUpdaterStatus('Update check failed', 5000);
      break;
  }
};

// --- Quota gauges in status bar ---
// One bar per limit window the usage API reports — a 5-hour session window, a
// weekly all-models window, and a weekly window per model. Which one bites
// first varies, and the 5-hour is usually the emptiest while resetting within
// the day, so showing a single window would read as "plenty left" while a
// weekly one is the one actually running out. Rows come from the API
// self-describing, so a newly launched model gets a bar without a code change.
// The gauge itself is StatusBar.tsx's (statusBarView.quota).

// shortQuotaLabel and the bars themselves: StatusBar.tsx.

export function quotaRowsFor(usage: QuotaUsage | null | undefined, runtime: string): QuotaRow[] {
  // Prefer the API's self-describing rows; fall back to the flat 5-hour keys.
  const rows: QuotaRow[] = Array.isArray(usage?.limits) && usage!.limits!.length
    ? usage!.limits!
    : (usage?.session !== undefined
      ? [{ kind: 'session', label: 'Current session', percent: usage.session, reset: usage.sessionReset }]
      : []);
  return rows.map(r => ({ runtime, ...r }));
}

/**
 * Claude's bars. With more than one account (a folder each, CLAUDE_CONFIG_DIR),
 * those of the session in front, which say whose they are. A session that has
 * just started has no bars until its account is known: never another's.
 */
async function claudeQuota(): Promise<QuotaGroupView | null> {
  if (!severalAccounts()) {
    const rows = quotaRowsFor(await (window.api.getUsage() as Promise<QuotaUsage>).catch(() => ({})), 'claude');
    return rows.length ? { runtime: 'claude', rows } : null;
  }
  const { current, pending, accounts } = await window.api.getClaudeAccounts(app.activeSessionId) as ClaudeAccountsAnswer;
  if (pending) return null;
  const usage = await (window.api.getUsage(current) as Promise<QuotaUsage>).catch((err: Error) => ({ _error: true, message: err.message }) as QuotaUsage);
  const rows = quotaRowsFor(usage, 'claude');
  const failed = usage?._rateLimited ? 'The usage was asked for too often. It is read again in a few minutes.'
    : usage?._error ? 'The usage cannot be read. The sign-in may have expired: a session with this account renews it.' : undefined;
  if (!rows.length && !failed) return null; // Claude is switched off
  const account = accounts.find(item => item.id === current);
  return { runtime: 'claude', rows, account: { label: account?.label || current, dir: account?.dir || current, note: rows.length ? undefined : failed } };
}

// The last turn wins: the user may change session while an answer is on its way.
let quotaTurn = 0;
let codexQuota: QuotaGroupView | null = null;

/** `sessionOnly`: another session is in front, so only Claude's bars may change. */
export async function refreshQuotaGauge({ sessionOnly = false }: { sessionOnly?: boolean } = {}): Promise<void> {
  const turn = ++quotaTurn;
  try {
    // Both CLIs, in parallel and independently: one being signed out or
    // switched off must not cost the other its bars.
    const [claude, codexUsage] = await Promise.all([
      claudeQuota().catch(() => null),
      sessionOnly ? null : (window.api.getCodexUsage?.() as Promise<QuotaUsage> | undefined)?.catch(() => ({})) ?? {},
    ]);
    if (codexUsage) {
      const rows = quotaRowsFor(codexUsage, 'codex');
      codexQuota = rows.length ? { runtime: 'codex', rows } : null;
    }
    if (turn !== quotaTurn) return;
    const groups = [claude, codexQuota].filter((group): group is QuotaGroupView => !!group);
    // Nothing to show: hidden, with the bars it had.
    if (!groups.length) { updateStatusBar({ quotaShown: false }); return; }

    updateStatusBar({ quota: groups, quotaShown: true });
  } catch {}
}

/** This module's functions by name, for the tests' page globals (testing/page-names/app/shell/install.ts); nothing publishes them in the app. */
export const globals = { sessionMemoryElement, paintSessionMemory };

/**
 * Runs the statements of app.js's lines 1719-1985 that are not declarations,
 * in order: the resource status (first run, interval, visibility, clicks), the
 * activity text listener, the updater listener, the quota gauge (first run,
 * interval, harness listener, click), initFilePanel and initCommandCatalog.
 */
export function startStatusBar(): void {
  // The status bar and the update toast are React (StatusBar.tsx), drawn now in their containers. The resources open the
  // Task Manager on a click or Enter/Space in the main window only (a project's window shows no status); the gauge opens
  // the Stats tab.
  const mainWindow = !projectWindow() && !sessionWindow();
  const bar = document.getElementById('status-bar');
  if (bar) {
    mountIsland(bar, createElement(StatusBar, {
      onOpenResources: mainWindow ? () => openProcessViewer() : undefined,
      onOpenQuota: () => { queryInPage<HTMLElement>('.sidebar-tab[data-tab="stats"]')?.click(); },
    }), { sync: true });
  }
  const toast = document.getElementById('update-toast');
  if (toast) {
    mountIsland(toast, createElement(UpdateToast, {
      host: toast,
      onRestart: () => { window.api.updaterInstall(); },
      onDismiss: (version: string) => {
        const now = updateToastView.get();
        if (now) updateToastView.set({ ...now, shown: false });
        localStorage.setItem('update-dismissed', version);
      },
    }), { sync: true });
  }
  refreshResourceStatus();
  every('resources', RESOURCE_STATUS_MS, refreshResourceStatus);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshResourceStatus(); });

  window.api.onStatusUpdate((text, type) => {
    if (activityTimer) clearTimeout(activityTimer);
    updateStatusBar({ activity: { text: text as string, className: type === 'done' ? 'status-done' : '' } });
    if (!text || type === 'done') {
      activityTimer = setTimeout(() => {
        updateStatusBar({ activity: { text: '', className: '' } });
      }, type === 'done' ? 3000 : 0);
    }
  });

  window.api.onUpdaterEvent(updaterHandler);

  refreshQuotaGauge();
  every('quota', 5 * 60 * 1000, refreshQuotaGauge);

  // Switching a CLI on or off changes which bars belong on the gauge and which
  // sessions belong in the sidebar. Both are otherwise only refreshed on a timer.
  window.api.onHarnessesChanged?.(() => {
    refreshQuotaGauge();
    loadProjects({ resort: true });
  });
  // The gauge's click: StatusBar's onOpenQuota, above.

  // The Claude accounts: the menus offer them, and with more than one the gauge
  // follows the session in front.
  const followAccount = (): void => { if (mainWindow) void refreshQuotaGauge({ sessionOnly: true }); };
  void loadClaudeAccounts();
  let several = severalAccounts();
  claudeAccounts.subscribe(() => {
    if (several !== severalAccounts()) followAccount();
    several = severalAccounts();
  });
  window.api.onClaudeAccountsChanged?.((sessionId) => {
    // A session told its account, or the list changed.
    if (sessionId === null || !severalAccounts()) void loadClaudeAccounts();
    else if (sessionId === app.activeSessionId) followAccount();
  });
  sessionInFront.subscribe(() => { if (severalAccounts()) followAccount(); });

  // --- Initialize file panel (MCP bridge UI) ---
  initFilePanel();
  // The Commands button goes before the project files button initFilePanel adds.
  commandsMain()?.initCommandCatalog().then(() => { improverMain()?.initPromptImprover(); });
}
