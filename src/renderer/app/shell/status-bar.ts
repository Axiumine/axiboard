// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The status bar: the default counts, RAM and disk (and the memory each live
// session uses on its row), the activity text main sends, the quota gauges, and
// the two initialisers that end the page's boot (the file panel, the command
// catalog). What an update says is update-notice.tsx's.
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
import { queryInPage, queryAllInPage } from '../../views/sidebar/page-lookups';
import { refreshSidebarCounts } from '../../views/sidebar/sidebar-counts';
import { setTabFigure } from '../../views/sidebar/tab-figures';
import { StatusBar, updateStatusBar, type QuotaGroupView, type QuotaRow } from './StatusBar';
import { claudeLimitReached, codexLimitReached, limitsReached } from './limit-offer';
import { RESOURCE_STATUS_MS, app, el, projectWindow, sessionWindow } from './state';
import { loadProjects } from './projects';
import { followUpdates } from './update-notice';
import { initFilePanel } from '../../views/files/file-panel';
import { claudeAccounts, loadClaudeAccounts, sessionInFront, severalAccounts } from '../../state/claude-accounts';
import type { UsageAnswer } from '../../../common/ipc/types';
import { maybe } from '../../../common/maybe';
import { saidBy } from '../../../common/unknown-values';
import { optionalApi } from '../../state/optional-api';
import type { ClaudeAccountsAnswer } from '../../../../shared/src/remote/dto';
import { ramShare } from '../../../../shared/src/icon-figure';
import { readTime } from '../../../../shared/src/quota-bars';
import { sessionCounts } from '../../../../shared/src/status-counts';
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

// Status bar
let activityTimer: ReturnType<typeof setTimeout> | null = null;

export function renderDefaultStatus(): void {
  const sessions = sessionCounts(
    app.activePtyIds.size,
    app.cachedAllProjects.flatMap((p) => p.sessions),
  );
  const parts = [sessions.text, `${app.cachedAllProjects.length} folders`];
  const projectCount = (maybe(app.cachedProjectTreeAll)?.projects || []).filter((p) => p.status === 'active').length;
  if (projectCount > 0) parts.push(`${projectCount} project${projectCount === 1 ? '' : 's'}`);
  updateStatusBar({ info: parts.join(' \u00b7 '), infoTip: sessions.title });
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
  const bytes = app.sessionMemoryById.get(String(el.dataset.sessionId));
  const shown = bytes !== undefined && Number.isFinite(bytes) && bytes > 0;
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
  const showStatus = !!maybe(el('statusBarResources')) && !projectWindow() && !sessionWindow();
  // The sidebar's plans and opened files, counted at the same pace.
  if (showStatus) void refreshSidebarCounts();
  try {
    const usage = await window.api.getProcessUsage();
    app.sessionMemoryById = UsageChart.sessionMemory(usage);
    queryAllInPage<HTMLElement>('.session-ram[data-session-id]').forEach(paintSessionMemory);
    if (!showStatus) return;
    const status = UsageChart.resourceStatus(usage);
    setTabFigure('tasks', ramShare(usage));
    // Each part in amber or red when it gets close to its limit.
    const measured: [text: string, level: string][] = [
      [status.ram, status.ramLevel],
      [status.disk, status.diskLevel],
    ];
    const parts = measured.filter(([text]) => text);
    updateStatusBar({
      resources: {
        parts: parts.map(([text, level]) => ({ text, level })),
        title: status.title ? `${status.title}\nClick to open the Task Manager` : 'Open the Task Manager',
      },
    });
  } catch {
    // Main could not measure: the figures shown stay until the next measurement.
  }
}

// --- Quota gauges in status bar ---
// One bar per limit window the CLI reports — a 5-hour session window, a
// weekly all-models window, and a weekly window per model. Which one bites
// first varies, and the 5-hour is usually the emptiest while resetting within
// the day, so showing a single window would read as "plenty left" while a
// weekly one is the one actually running out. Rows come self-describing, so a
// newly launched model gets a bar without a code change.
// The gauge itself is StatusBar.tsx's (statusBarView.quota).

// shortQuotaLabel and the bars themselves: StatusBar.tsx.

export function quotaRowsFor(usage: UsageAnswer | null | undefined, runtime: string): QuotaRow[] {
  // Prefer the self-describing rows; fall back to the flat 5-hour keys.
  const limits = usage?.limits;
  const rows: QuotaRow[] = Array.isArray(limits) && limits.length ? limits : sessionRow(usage);
  return rows.map((r) => ({ runtime, ...r }));
}

/** The 5-hour window alone, from the flat keys of a usage with no rows of its own; none without them. */
function sessionRow(usage: UsageAnswer | null | undefined): QuotaRow[] {
  return usage?.session !== undefined ? [{ kind: 'session', label: 'Current session', percent: usage.session, reset: usage.sessionReset }] : [];
}

/** A CLI's bars with when they were read, or why it has none; null when it says neither, as one that is switched off. */
function quotaOf(usage: UsageAnswer | null | undefined, runtime: string): QuotaGroupView | null {
  const rows = quotaRowsFor(usage, runtime);
  const note = !rows.length && usage?._error ? usage.message || 'The usage cannot be read.' : undefined;
  return rows.length || note ? { runtime, rows, readAt: readTime(usage), note } : null;
}

/** The CLIs that had bars since the window opened. */
const hadBars = new Set<string>();

/** What the gauge has of a CLI with one account: why it has no bars only once it had some, as one that is not signed in never does. */
function quotaOfOne(usage: UsageAnswer | null | undefined, runtime: string): QuotaGroupView | null {
  const quota = quotaOf(usage, runtime);
  if (quota?.rows.length) hadBars.add(runtime);
  return hadBars.has(runtime) ? quota : null;
}

/** Whose the bars are: the account's name and folder. */
function accountOf(accounts: ClaudeAccountsAnswer['accounts'], current: ClaudeAccountsAnswer['current']): NonNullable<QuotaGroupView['account']> {
  const account = accounts.find((item) => item.id === current);
  return { label: account?.label || current, dir: account?.dir || current };
}

let claudeAgain: ReturnType<typeof setTimeout> | null = null;

/** Claude Code may have the limits a minute after it gave none: one more turn before the next round. Whether the CLI is asked is for usage-cache.ts to say. */
function askClaudeAgain(usage: UsageAnswer | null | undefined): void {
  if (!usage?._error || claudeAgain) return;
  claudeAgain = setTimeout(() => {
    void refreshQuotaGauge({ sessionOnly: true }).then(() => (claudeAgain = null));
  }, 60_000);
}

/**
 * Claude's bars. With more than one account (a folder each, CLAUDE_CONFIG_DIR),
 * those of the session in front, which say whose they are. A session that has
 * just started has no bars until its account is known: never another's.
 */
async function claudeQuota(): Promise<QuotaGroupView | null> {
  if (!severalAccounts()) {
    const own = await window.api.getUsage().catch((): UsageAnswer => ({}));
    askClaudeAgain(own);
    return quotaOfOne(own, 'claude');
  }
  const { current, pending, accounts } = await window.api.getClaudeAccounts(app.activeSessionId);
  if (pending) return null;
  const usage = await window.api.getUsage(current).catch((err: unknown): UsageAnswer => ({ _error: true, message: saidBy(err) }));
  askClaudeAgain(usage);
  const quota = quotaOf(usage, 'claude');
  return quota && { ...quota, account: accountOf(accounts, current) };
}

/** Codex's usage as the preload is asked for it; one that answers with nothing counts as no figures. */
const askCodexUsage = (): Promise<UsageAnswer> | undefined => optionalApi()?.getCodexUsage?.();
const NO_USAGE: UsageAnswer = {};

// The last turn wins: the user may change session while an answer is on its way.
let quotaTurn = 0;
let codexQuota: QuotaGroupView | null = null;
let codexReached = false;

/** What Codex answered: its bars, kept for the turns that do not ask it again. */
function takeCodexUsage(usage: UsageAnswer): void {
  codexQuota = quotaOfOne(usage, 'codex');
  codexReached = codexLimitReached(usage.limitReached, codexQuota?.rows ?? []);
}

/** The gauge with the bars of each CLI that has some; hidden, with the bars it had, when none has. */
function showQuota(claude: QuotaGroupView | null): void {
  // Before the gauge hides: "no limit reached" must get through too.
  limitsReached.set({ claude: claudeLimitReached(claude?.rows ?? []), codex: codexReached });
  const groups = [claude, codexQuota].filter((group): group is QuotaGroupView => !!group);
  if (!groups.length) {
    updateStatusBar({ quotaShown: false });
    return;
  }
  updateStatusBar({ quota: groups, quotaShown: true });
}

/** `sessionOnly`: another session is in front, so only Claude's bars may change. */
export async function refreshQuotaGauge({ sessionOnly = false }: { sessionOnly?: boolean } = {}): Promise<void> {
  const turn = ++quotaTurn;
  try {
    // Both CLIs, in parallel and independently: one being signed out or
    // switched off must not cost the other its bars.
    const [claude, codexUsage] = await Promise.all([claudeQuota().catch(() => null), sessionOnly ? null : (askCodexUsage()?.catch((): UsageAnswer => ({})) ?? NO_USAGE)]);
    if (codexUsage) takeCodexUsage(codexUsage);
    if (turn === quotaTurn) showQuota(claude);
  } catch {
    // An answer of a shape no gauge can draw: the bars shown stay until the next turn.
  }
}

/** This module's functions by name, for the tests' page globals (testing/page-names/app/shell/install.ts); nothing publishes them in the app. */
export const globals = { sessionMemoryElement, paintSessionMemory };

/** The activity text main sends: a finished one shows for a moment, an empty one clears at once. */
function followStatusText(): void {
  window.api.onStatusUpdate((text, type) => {
    if (activityTimer) clearTimeout(activityTimer);
    updateStatusBar({ activity: { text, className: type === 'done' ? 'status-done' : '' } });
    if (!text || type === 'done') {
      activityTimer = setTimeout(
        () => {
          updateStatusBar({ activity: { text: '', className: '' } });
        },
        type === 'done' ? 3000 : 0,
      );
    }
  });
}

/** The Claude accounts: the menus offer them, and with more than one the gauge follows the session in front. */
function followAccounts(mainWindow: boolean): void {
  const followAccount = (): void => {
    if (mainWindow) void refreshQuotaGauge({ sessionOnly: true });
  };
  void loadClaudeAccounts();
  let several = severalAccounts();
  claudeAccounts.subscribe(() => {
    if (several !== severalAccounts()) followAccount();
    several = severalAccounts();
  });
  optionalApi()?.onClaudeAccountsChanged?.((sessionId) => {
    // A session told its account, or the list changed.
    if (sessionId === null || !severalAccounts()) void loadClaudeAccounts();
    else if (sessionId === app.activeSessionId) followAccount();
  });
  sessionInFront.subscribe(() => {
    if (severalAccounts()) followAccount();
  });
}

/**
 * Runs the statements of app.js's lines 1719-1985 that are not declarations,
 * in order: the resource status (first run, interval, visibility, clicks), the
 * activity text listener, the updater listener, the quota gauge (first run,
 * interval, harness listener, click), initFilePanel and initCommandCatalog.
 */
export function startStatusBar(): void {
  // The status bar is React (StatusBar.tsx), drawn now in its container. The resources open the
  // Task Manager on a click or Enter/Space in the main window only (a project's window shows no status); the gauge opens
  // the Stats tab.
  const mainWindow = !projectWindow() && !sessionWindow();
  const bar = document.getElementById('status-bar');
  if (bar) {
    mountIsland(
      bar,
      createElement(StatusBar, {
        onOpenResources: mainWindow ? () => openProcessViewer() : undefined,
        onOpenQuota: () => {
          queryInPage('.sidebar-tab[data-tab="stats"]')?.click();
        },
      }),
      { sync: true },
    );
  }
  void refreshResourceStatus();
  every('resources', RESOURCE_STATUS_MS, () => void refreshResourceStatus());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void refreshResourceStatus();
  });

  followStatusText();

  followUpdates();

  void refreshQuotaGauge();
  every('quota', 5 * 60 * 1000, () => void refreshQuotaGauge());

  // Switching a CLI on or off changes which bars belong on the gauge and which
  // sessions belong in the sidebar. Both are otherwise only refreshed on a timer.
  optionalApi()?.onHarnessesChanged?.(() => {
    void refreshQuotaGauge();
    void loadProjects({ resort: true });
  });
  // The gauge's click: StatusBar's onOpenQuota, above.

  followAccounts(mainWindow);

  // --- Initialize file panel (MCP bridge UI) ---
  initFilePanel();
  // The Commands button goes before the project files button initFilePanel adds.
  void commandsMain()
    ?.initCommandCatalog()
    .then(() => {
      void improverMain()?.initPromptImprover();
    });
}
