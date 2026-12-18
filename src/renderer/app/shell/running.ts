// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running sessions: dismissing a row with nothing behind it, the Stop button of
// the terminal header, the adaptive poll of the PTYs that are alive, the
// running indicators of the rows and grid cards, the terminal header's status
// and PTY title, and the sidebar's time-ago labels.
//
// Was legacy app.js lines 834-1010 (R22a). Its state and elements (activePtyIds,
// activeSessionId, gridViewActive, the caches, POLL_FAST_MS, ideLostSessions,
// terminalHeader, ...) are state.ts's; the other modules' functions are
// imported (R23c). removeSessionFromTrees and updateProjectStatusDots are the
// project helpers' (projectHelpers()); updateCommandCatalogButton and
// updatePromptImproverButton the command palette's and the prompt improver's
// (commandsMain(), improverMain(): none in a window without them).
import type { PendingSession } from './state';
import { byIdInPage, queryAllInPage } from '../../views/sidebar/page-lookups';
import { setTabFigure } from '../../views/sidebar/tab-figures';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { every, rearm } from './scheduler';
import { POLL_FAST_MS, POLL_IDLE_MS, app, attentionSessions, el, ideLostSessions, openSessions, pendingSessions, responseReadySessions, sessionBusyState, sessionEventTimes, sessionMap } from './state';
import { setActiveSession } from './core';
import { refreshSidebar, updateSearchActions } from './sidebar-controls';
import { destroySession, forgetPersistedTerminalSession, forgetTerminalHistory } from '../../terminal/terminal-manager';
import { syncStoppedSession } from '../../views/stopped-session/stopped-session';
import { formatDate } from '../../ui/utils';
import { activeTaskView } from '../../views/task-runner/task-runner';
import { dropChatDraft } from '../../views/chat/chat-drafts';
import { gridCards } from '../../views/grid/grid-view';
import { projectHelpers } from '../../views/projects/helpers-island';
import { commandsMain } from '../../views/commands/CommandPalette';
import { improverMain } from '../../views/prompt-improver/PromptImproverMain';


// --- Stop session helper ---
/**
 * A row for a session that never produced a transcript, and is not running.
 *
 * These exist so a session that died on launch can be relaunched or read, but
 * nothing on disk backs them — so nothing else can ever clear them, and without
 * a way out they sit in the sidebar for good.
 */
export function isDismissibleSession(sessionId: string): boolean {
  return pendingSessions.has(sessionId) && !app.activePtyIds.has(sessionId);
}

/** Drop such a row. Purely renderer state, so it cannot come back. */
export function dismissSession(sessionId: string): void {
  const session = sessionMap().get(sessionId);
  pendingSessions.delete(sessionId);
  // Main keeps what the session was started with, its first prompt: it is not needed once the row is gone. Not waited for.
  void Promise.resolve().then(() => window.api.forgetSessionLaunch(sessionId)).catch(() => { /* main cannot be asked: nothing to forget */ });
  sessionMap().delete(sessionId);
  for (const projList of [app.cachedProjects, app.cachedAllProjects]) {
    for (const proj of projList) {
      proj.sessions = proj.sessions.filter(s => s.sessionId !== sessionId);
    }
  }
  projectHelpers().removeSessionFromTrees(sessionId);
  dropChatDraft(sessionId);
  if (openSessions.has(sessionId)) destroySession(sessionId);
  else {
    forgetTerminalHistory(sessionId);
    if (session?.type === 'terminal') forgetPersistedTerminalSession(sessionId);
  }
  if (app.activeSessionId === sessionId) {
    setActiveSession(null);
    el('terminalHeader').style.display = 'none';
    el('placeholder').style.display = '';
  }
  attentionSessions.delete(sessionId);
  responseReadySessions.delete(sessionId);
  refreshSidebar();
}

export async function confirmAndStopSession(sessionId: string): Promise<void> {
  if (!confirmOnTarget('Stop this session?')) return;
  const stopped = await window.api.stopSession(sessionId) as { unconfirmed?: boolean; error?: string } | null | undefined;
  // Its terminal is closed anyway; an OpenCode agent may still run in OpenCode's service.
  if (stopped?.unconfirmed) alertOnTarget(stopped.error);
  app.activePtyIds.delete(sessionId);
  if (!app.gridViewActive && app.activeSessionId === sessionId) {
    setActiveSession(null);
    el('terminalHeader').style.display = 'none';
    el('placeholder').style.display = '';
  }
  refreshSidebar();
}

// --- Poll for active PTY sessions ---
// Adaptive cadence: poll fast (3s) only while PTYs are running; when idle, back
// off to 30s. Every renderer path that starts a session (launchNewSession,
// openSession, launchTerminalSession, onSessionDetected/Forked) calls
// pollActiveSessions() explicitly, which re-arms the fast cadence immediately.
// The 30s idle floor still catches sessions started outside the renderer
// (scheduler-spawned PTYs, other windows) within at most 30s.
// (POLL_FAST_MS and POLL_IDLE_MS: state.ts.)

export function scheduleActiveSessionsPoll(): void {
  const delay = app.activePtyIds.size > 0 ? POLL_FAST_MS : POLL_IDLE_MS;
  // The polling chain (scheduler.ts): one timer, re-armed.
  rearm('active-sessions', delay, pollActiveSessions);
}

/** What runs after each poll, with the ids it found (attach-running.ts, from the start of the main window). */
const afterPollListeners = new Set<(ids: string[]) => void>();

/** Runs `listener` after every poll of the running sessions; returns the way to stop it. */
export function afterActiveSessionsPoll(listener: (ids: string[]) => void): () => void {
  afterPollListeners.add(listener);
  return () => { afterPollListeners.delete(listener); };
}

export async function pollActiveSessions(): Promise<void> {
  try {
    const ids = await window.api.getActiveSessions() as string[];
    // A new session that just came alive is news. A resumed one keeps its
    // place until the agent does something.
    for (const id of ids) {
      if (app.activePtyIds.has(id)) continue;
      const pending = pendingSessions.get(id) as (PendingSession & { restored?: boolean }) | undefined;
      if (pending && !pending.restored) sessionEventTimes.set(id, Date.now());
    }
    app.activePtyIds = new Set(ids);
    updateRunningIndicators();
    updateTerminalHeader();
    syncStoppedSession();
    for (const listener of afterPollListeners) listener(ids);
  } catch {}
  scheduleActiveSessionsPoll();
}

export function updateRunningIndicators(): void {
  setTabFigure('sessions', app.activePtyIds.size);
  queryAllInPage<HTMLElement>('.session-item').forEach(item => {
    const id = item.dataset.sessionId as string;
    const running = app.activePtyIds.has(id);
    item.classList.toggle('has-running-pty', running);
    if (!running) {
      // Unread and needs-you stay until the user looks; only busy needs a PTY.
      item.classList.remove('cli-busy');
      item.classList.toggle('needs-attention', attentionSessions.has(id));
      item.classList.toggle('response-ready', responseReadySessions.has(id));
      sessionBusyState.delete(id);
    }
    const dot = item.querySelector('.session-status-dot');
    if (dot) dot.classList.toggle('running', running);
  });
  // Update slug group running dots
  queryAllInPage('.slug-group').forEach(group => {
    const hasRunning = group.querySelector('.session-item.has-running-pty') !== null;
    const dot = group.querySelector('.slug-group-dot');
    if (dot) dot.classList.toggle('running', hasRunning);
  });
  projectHelpers().updateProjectStatusDots();
  // Update grid card dots and status text
  for (const [sid, card] of gridCards()) {
    const running = app.activePtyIds.has(sid);
    const busy = sessionBusyState.get(sid) || false;
    const dot = card.querySelector('.grid-card-dot');
    if (dot) dot.className = 'grid-card-dot ' + (busy ? 'busy' : (running ? 'running' : 'stopped'));
    const footer = card.querySelector('.grid-card-footer');
    if (footer) footer.children[0].textContent = running ? 'Running' : 'Stopped';
    const stopBtn = card.querySelector<HTMLElement>('.grid-card-stop-btn');
    if (stopBtn) stopBtn.style.display = running ? '' : 'none';
  }
  updateSearchActions();
}

// Sessions that kept running in herdr-core while Axiboard was closed, and
// so lost their IDE server: their diffs show in the terminal until resumed.
// (ideLostSessions: state.ts.)

export function updateTerminalHeader(): void {
  if (!app.activeSessionId) return;
  const running = app.activePtyIds.has(app.activeSessionId);
  const ideLost = running && ideLostSessions.has(app.activeSessionId);
  el('terminalHeaderStatus').className = running ? 'running' : 'stopped';
  el('terminalHeaderStatus').textContent = running ? (ideLost ? 'Running · IDE off' : 'Running') : 'Stopped';
  el('terminalHeaderStatus').title = ideLost
    ? 'This session kept running while Axiboard was closed. Its diffs now show in the terminal; stop and resume it to bring Axiboard\'s diff view back.'
    : '';
  el('terminalStopBtn').style.display = running ? '' : 'none';
  commandsMain()?.updateCommandCatalogButton();
  improverMain()?.updatePromptImproverButton();
  updatePtyTitle();
}

export function updatePtyTitle(): void {
  if (!app.activeSessionId || !el('terminalHeaderPtyTitle')) return;
  const entry = openSessions.get(app.activeSessionId) as { ptyTitle?: string } | undefined;
  const title = entry?.ptyTitle || '';
  el('terminalHeaderPtyTitle').textContent = title;
  el('terminalHeaderPtyTitle').style.display = title ? '' : 'none';
}

/** Every top-level function of this range, for the tests' page globals (testing/page-names/app/shell/install.ts). */
export const globals = {
  isDismissibleSession, dismissSession, confirmAndStopSession, pollActiveSessions, updateRunningIndicators,
  updatePtyTitle,
};

/** What app.js ran at load in lines 834-1010, in order: the Stop button, the first poll, the time-ago ticker. */
export function startRunning(): void {
  // --- Terminal header controls ---
  el('terminalStopBtn').addEventListener('click', () => {
    if (activeTaskView()) return;
    if (app.activeSessionId) void confirmAndStopSession(app.activeSessionId);
  });

  scheduleActiveSessionsPoll();

  // Refresh sidebar timeago labels every 30s so "just now" ticks forward
  every('time-ago', 30000, () => {
    for (const [sessionId, session] of sessionMap()) {
      if (!session.modified) continue;
      const item = byIdInPage('si-' + sessionId);
      if (!item) continue;
      const timeEl = item.querySelector('.session-time');
      if (!timeEl) continue;
      const msgSuffix = session.messageCount ? ' · ' + (session.messageCount as number) + ' msgs' : '';
      timeEl.textContent = formatDate(new Date(session.modified as string | number)) + msgSuffix;
    }
  });
}
