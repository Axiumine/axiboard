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
// imported (R23c), or given (RunningPage). removeSessionFromTrees and updateProjectStatusDots are the
// project helpers' (projectHelpers()); updateCommandCatalogButton and
// updatePromptImproverButton the command palette's and the prompt improver's
// (commandsMain(), improverMain(): none in a window without them).
import { byIdInPage, queryAllInPage } from '../../views/sidebar/page-lookups';
import { setTabFigure } from '../../views/sidebar/tab-figures';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { every, rearm } from './scheduler';
import { POLL_FAST_MS, POLL_IDLE_MS, app, attentionSessions, el, ideLostSessions, openSessions, pendingSessions, responseReadySessions, sessionBusyState, sessionEventTimes, sessionMap } from './state';
import { waitOf, watchWaits } from '../../views/needs/session-waits';
import { showPtyTitle } from '../../views/session-header/pty-title';
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import { setActiveSession } from './core';
import { destroySession, forgetPersistedTerminalSession, forgetTerminalHistory } from '../../terminal/terminal-manager';
import { formatDate } from '../../ui/utils';
import { dropChatDraft } from '../../views/chat/chat-drafts';
import { projectHelpers } from '../../views/projects/helpers-island';
import { commandsMain } from '../../views/commands/CommandPalette';
import { improverMain } from '../../views/prompt-improver/PromptImproverMain';
import { runningPage } from './seams';
import { present } from '../../../common/present';
import { maybe } from '../../../common/maybe';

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
  void Promise.resolve()
    .then(() => window.api.forgetSessionLaunch(sessionId))
    .catch(() => {
      /* main cannot be asked: nothing to forget */
    });
  sessionMap().delete(sessionId);
  for (const projList of [app.cachedProjects, app.cachedAllProjects]) {
    for (const proj of projList) {
      proj.sessions = proj.sessions.filter((s) => s.sessionId !== sessionId);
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
  runningPage.sidebar.refreshSidebar();
}

export async function confirmAndStopSession(sessionId: string): Promise<void> {
  if (!confirmOnTarget('Stop this session?')) return;
  const stopped = await window.api.stopSession(sessionId);
  // Its terminal is closed anyway; an OpenCode agent may still run in OpenCode's service.
  if (stopped?.unconfirmed) alertOnTarget(stopped.error);
  app.activePtyIds.delete(sessionId);
  if (!app.gridViewActive && app.activeSessionId === sessionId) {
    setActiveSession(null);
    el('terminalHeader').style.display = 'none';
    el('placeholder').style.display = '';
  }
  runningPage.sidebar.refreshSidebar();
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
  rearm('active-sessions', delay, () => void pollActiveSessions());
}

/** What runs after each poll, with the ids it found (attach-running.ts, from the start of the main window). */
const afterPollListeners = new Set<(ids: string[]) => void>();

/** Runs `listener` after every poll of the running sessions; returns the way to stop it. */
export function afterActiveSessionsPoll(listener: (ids: string[]) => void): () => void {
  afterPollListeners.add(listener);
  return () => {
    afterPollListeners.delete(listener);
  };
}

export async function pollActiveSessions(): Promise<void> {
  try {
    const ids = await window.api.getActiveSessions();
    // A new session that just came alive is news. A resumed one keeps its
    // place until the agent does something.
    for (const id of ids) {
      if (app.activePtyIds.has(id)) continue;
      const pending = pendingSessions.get(id);
      if (pending && !pending.restored) sessionEventTimes.set(id, Date.now());
    }
    app.activePtyIds = new Set(ids);
    updateRunningIndicators();
    updateTerminalHeader();
    runningPage.stoppedSessions.syncStoppedSession();
    for (const listener of afterPollListeners) listener(ids);
  } catch {
    // Main did not answer, or a listener threw: the next poll, armed below, tries again.
  }
  scheduleActiveSessionsPoll();
}

/** A session row's marks, as its PTY is running or not. */
function markSessionRow(item: HTMLElement): void {
  const id = String(item.dataset.sessionId);
  const running = app.activePtyIds.has(id);
  item.classList.toggle('has-running-pty', running);
  if (!running) {
    // Unread and needs-you stay until the user looks; only busy needs a PTY.
    item.classList.remove('cli-busy');
    item.classList.toggle('needs-attention', attentionSessions.has(id));
    item.classList.toggle('response-ready', responseReadySessions.has(id));
    sessionBusyState.delete(id);
  }
  item.querySelector('.session-status-dot')?.classList.toggle('running', running);
}

/** What the dot of a session's grid card says. */
function dotState(sessionId: string): string {
  if (sessionBusyState.get(sessionId)) return 'busy';
  return app.activePtyIds.has(sessionId) ? 'running' : 'stopped';
}

/** The names of the five states, as the lists of sessions say them. */
const STATE_NAMES = Object.fromEntries(SessionViewModel.STATUS_BUCKETS) as Record<ReturnType<typeof SessionViewModel.liveStateOf>, string>;

let waitsFollowed: (() => void) | null = null;

/** A card of the Overview names the state its session is in; a grid card says whether it runs. */
function markCardState(sessionId: string, card: HTMLElement, status: HTMLElement): void {
  const running = app.activePtyIds.has(sessionId);
  if (!card.classList.contains('ov-card')) {
    status.textContent = running ? 'Running' : 'Stopped';
    return;
  }
  // From the first card on: what the sessions wait for is read, and the cards told of each change.
  waitsFollowed ??= watchWaits(updateRunningIndicators);
  const state = SessionViewModel.liveStateOf(sessionId, {
    needsInput: (id) => attentionSessions.has(id) || !!waitOf(id),
    isBusy: (id) => !!sessionBusyState.get(id),
    isResponseReady: (id) => responseReadySessions.has(id),
    isRunning: (id) => app.activePtyIds.has(id),
  });
  status.dataset.state = state;
  card.dataset.state = state;
  status.textContent = STATE_NAMES[state];
}

/** A grid card's dot, status text and Stop button. */
function markGridCard(sessionId: string, card: HTMLElement): void {
  const running = app.activePtyIds.has(sessionId);
  const dot = card.querySelector('.grid-card-dot');
  if (dot) dot.className = 'grid-card-dot ' + dotState(sessionId);
  const footer = card.querySelector('.grid-card-footer');
  if (footer) markCardState(sessionId, card, present(footer.children[0] as HTMLElement | undefined, 'the status of the card'));
  const stopBtn = card.querySelector<HTMLElement>('.grid-card-stop-btn');
  if (stopBtn) stopBtn.style.display = running ? '' : 'none';
}

export function updateRunningIndicators(): void {
  setTabFigure('sessions', app.activePtyIds.size);
  queryAllInPage<HTMLElement>('.session-item').forEach(markSessionRow);
  // Update slug group running dots
  queryAllInPage('.slug-group').forEach((group) => {
    const hasRunning = group.querySelector('.session-item.has-running-pty') !== null;
    group.querySelector('.slug-group-dot')?.classList.toggle('running', hasRunning);
  });
  projectHelpers().updateProjectStatusDots();
  // Update grid card dots and status text
  for (const [sid, card] of runningPage.grid.gridCards()) markGridCard(sid, card);
  runningPage.sidebar.updateSearchActions();
}

// Sessions that kept running in herdr-core while Axiboard was closed, and
// so lost their IDE server: their diffs show in the terminal until resumed.
// (ideLostSessions: state.ts.)

export function updateTerminalHeader(): void {
  if (!app.activeSessionId) return;
  const running = app.activePtyIds.has(app.activeSessionId);
  const ideLost = running && ideLostSessions.has(app.activeSessionId);
  el('terminalHeaderStatus').className = running ? 'running' : 'stopped';
  const runningText = ideLost ? 'Running · IDE off' : 'Running';
  el('terminalHeaderStatus').textContent = running ? runningText : 'Stopped';
  el('terminalHeaderStatus').title = ideLost ? "This session kept running while Axiboard was closed. Its diffs now show in the terminal; stop and resume it to bring Axiboard's diff view back." : '';
  el('terminalStopBtn').style.display = running ? '' : 'none';
  commandsMain()?.updateCommandCatalogButton();
  improverMain()?.updatePromptImproverButton();
  updatePtyTitle();
}

export function updatePtyTitle(): void {
  if (!app.activeSessionId || !maybe(el('terminalHeaderPtyTitle'))) return;
  const entry = openSessions.get(app.activeSessionId) as { ptyTitle?: string } | undefined;
  const title = entry?.ptyTitle || '';
  showPtyTitle(el('terminalHeaderPtyTitle'), title, el('terminalHeaderName').textContent);
}

/** Every top-level function of this range, for the tests' page globals (testing/page-names/app/shell/install.ts). */
export const globals = {
  isDismissibleSession,
  dismissSession,
  confirmAndStopSession,
  pollActiveSessions,
  updateRunningIndicators,
  updatePtyTitle,
};

/** What app.js ran at load in lines 834-1010, in order: the Stop button, the first poll, the time-ago ticker. */
export function startRunning(): void {
  // --- Terminal header controls ---
  el('terminalStopBtn').addEventListener('click', () => {
    if (runningPage.taskRunner.activeTaskView()) return;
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
      const msgSuffix = !app.hideSidebarMessageCount && session.messageCount ? ` · ${session.messageCount} msgs` : '';
      timeEl.textContent = formatDate(new Date(session.modified)) + msgSuffix;
    }
  });
}
