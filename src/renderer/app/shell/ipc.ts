// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The IPC listeners of sessions: terminal output into the write buffers, a
// session detected or forked (re-keyed everywhere), a process that exited,
// terminal notifications (needs you), the CLI's busy state, subagents, window
// visibility, and what a paired phone is looking at or marked read.
//
// Was legacy app.js lines 313-561 without setSubagentActivity (R22a; that one
// is activity.ts). startIpc() subscribes them all.
//
// The state (activeSessionId, openSessions, ...) is state.ts's; the other
// modules' functions are imported (R23c). rekeyProjectSessionState,
// removeSessionFromTrees and updateProjectStatusDots are the project helpers'
// (projectHelpers()).
import { showPtyTitle } from '../../views/session-header/pty-title';
import { maybe } from '../../../common/maybe';
import { optionalApi } from '../../state/optional-api';
import type { PendingSession } from './state';
import { queryInPage, queryAllInPage } from '../../views/sidebar/page-lookups';
import { app, attentionSessions, el, openSessions, pendingSessions, sessionMap, sessionSubagentState } from './state';
import { bumpSessionEvent, clearAttention, clearNotifications, clearUnread, endAwaiting, isSessionSeen, markUnread, rekeySessionActivity, seedAwaiting, setActivity, setAwaiting, setSubagentActivity } from './activity';
import { tellBusyChange } from './busy-changes';
import { setActiveSession } from './core';
import { pollActiveSessions } from './running';
import { rekeySessionContext, seedSessionContext, setSessionContext } from '../../state/session-context';
import { holdsItsEnd, rekeySessionAwaiting } from '../../state/session-awaiting';
import { rekeySessionQuiet, seedSessionQuiet, setSessionQuiet } from '../../state/session-quiet';
import { refreshSidebar } from './sidebar-controls';
import { destroySession, rekeyTerminalHistory, wasIntentionalExit } from '../../terminal/terminal-manager';
import { moveTerminalOutput, receiveTerminalOutput } from '../../terminal/terminal-output';
import { dropChatDraft, rekeyChatDraft } from '../../views/chat/chat-drafts';
import { rekeyFilePanelState } from '../../views/files/file-panel';
import { isShell } from '../../../../shared/src/other-cli';
import { CHECK_COMMAND } from '../../../common/other-clis';
import { loadProjects } from './projects';
import { isRestarting } from '../../../common/restarting';
import { gridCards } from '../../views/grid/grid-view';
import { projectHelpers } from '../../views/projects/helpers-island';

/** A pending session as the listeners touch it. */
type PendingEntry = PendingSession & { sessionId?: string };

/** A session that is over for good: its terminal goes with its history, and so does what was typed in its Chat and not sent. */
function closeForGood(sessionId: string): void {
  destroySession(sessionId);
  dropChatDraft(sessionId);
}

/** Every top-level function of this range, for the tests' page globals (none: the listeners are started by startIpc). */
export const globals = {};

/**
 * A notice of a session's CLI. `kind` is classified by the session's harness in main, since the wording is per-CLI:
 * Claude says "needs your permission to use {tool}", codex says "Approval requested: <command>".
 */
function onNotice(sessionId: string, message: string, kind: unknown): void {
  // The question was answered, or dropped: nothing to say, only its mark to take away.
  if (kind === 'answered') {
    clearAttention(sessionId);
    return;
  }
  if (kind === 'attention' && !isSessionSeen(sessionId)) {
    attentionSessions.add(sessionId);
    tellBusyChange();
    bumpSessionEvent(sessionId);
    // The same session can be on screen in both tabs.
    queryAllInPage(`.session-item[data-session-id="${sessionId}"]`).forEach((item) => item.classList.add('needs-attention'));
    projectHelpers().updateProjectStatusDots();
  } else if (kind === 'idle') {
    // A completion notification is authoritative even if a quick turn never
    // produced a busy frame, or its busy state arrived under a temporary ID.
    // Active sessions are already being viewed, so they only need to go idle.
    // One that awaits something has not finished: setAwaiting says when it has.
    setActivity(sessionId, false);
    if (!isSessionSeen(sessionId) && !holdsItsEnd(sessionId)) markUnread(sessionId);
  }

  // Show in header if active
  if (sessionId === app.activeSessionId && maybe(el('terminalHeaderPtyTitle'))) {
    showPtyTitle(el('terminalHeaderPtyTitle'), message, el('terminalHeaderName').textContent);
  }
}

/** Its subagents, its context, its silence and what it awaited went with its process. */
function endLiveFigures(sessionId: string): void {
  if (sessionSubagentState.has(sessionId)) setSubagentActivity(sessionId, false);
  setSessionContext(sessionId, null);
  setSessionQuiet(sessionId, null);
  endAwaiting(sessionId);
}

/**
 * What every ended process takes with it. True when it was stopped to be resumed at once (restart-session.ts):
 * its terminal, its row and what is typed in its Chat then stay.
 */
function endedToBeResumed(sessionId: string): boolean {
  endLiveFigures(sessionId);
  if (!isRestarting(sessionId)) return false;
  void pollActiveSessions();
  return true;
}

/** They are shown even for a session this window has no terminal of. */
function rekeyLiveFigures(oldId: string, newId: string): void {
  rekeySessionContext(oldId, newId);
  rekeySessionQuiet(oldId, newId);
  rekeySessionAwaiting(oldId, newId);
}

/** What main says of the live sessions, and what was already known when this window loaded. */
function followLiveFigures(): void {
  window.api.onSessionContext(setSessionContext);
  window.api.onSessionQuiet(setSessionQuiet);
  window.api.onSessionAwaiting(setAwaiting);
  // A test's preload may lack it.
  optionalApi()
    ?.getSessionStates?.()
    .then((states) => {
      for (const state of states || []) {
        if (state.subagents) setSubagentActivity(state.sessionId, true);
        if (state.context) seedSessionContext(state.sessionId, state.context);
        if (state.quiet) seedSessionQuiet(state.sessionId, state.quiet);
        if (state.awaiting || state.background) seedAwaiting(state.sessionId, state);
      }
    })
    .catch(() => {});
}

type OpenEntry = NonNullable<ReturnType<typeof openSessions.get>>;

/**
 * The session `oldId` is `newId` from now on (its CLI told the real id, or forked it): its terminal and everything
 * kept under the old id move to the new one.
 */
function rekeyOpenSession(oldId: string, newId: string, entry: OpenEntry): void {
  entry.session.sessionId = newId;
  if (app.activeSessionId === oldId) setActiveSession(newId);
  rekeySessionActivity(oldId, newId);
  rekeyTerminalHistory(oldId, newId);
  moveTerminalOutput(oldId, newId);
  rekeyChatDraft(oldId, newId);
  projectHelpers().rekeyProjectSessionState(oldId, newId);

  // Re-key in openSessions
  openSessions.delete(oldId);
  openSessions.set(newId, entry);

  // Re-key file panel state for the new session ID
  rekeyFilePanelState(oldId, newId);

  // Re-key the pending entry so the sidebar row survives until the DB has real
  // data. Without this the old id keeps being re-injected by loadProjects and
  // the session appears twice.
  const pendingEntry = pendingSessions.get(oldId) as PendingEntry | undefined;
  pendingSessions.delete(oldId);
  if (pendingEntry) {
    pendingEntry.sessionId = newId;
    pendingSessions.set(newId, pendingEntry);
    // A name given before the id was the real one goes with it.
    if (entry.session.name) void window.api.renameSession(newId, entry.session.name);
  }
  sessionMap().delete(oldId);
  sessionMap().set(newId, entry.session);

  el('terminalHeaderId').textContent = newId;
}

/** Selects the session's row in the sidebar; the row, or null when there is none. */
function selectRow(sessionId: string): Element | null {
  const item = queryInPage(`[data-session-id="${sessionId}"]`);
  if (item) {
    queryAllInPage('.session-item.active').forEach((node) => node.classList.remove('active'));
    item.classList.add('active');
  }
  return item;
}

function onSessionDetected(tempId: string, realId: string): void {
  rekeyLiveFigures(tempId, realId);
  const entry = openSessions.get(tempId);
  if (!entry) return;
  rekeyOpenSession(tempId, realId, entry);

  // Refresh sidebar to show the new session, then select it
  void loadProjects().then(() => {
    selectRow(realId);
  });
  void pollActiveSessions();
}

function onSessionForked(oldId: string, newId: string): void {
  rekeyLiveFigures(oldId, newId);
  const entry = openSessions.get(oldId);
  if (!entry) return;
  rekeyOpenSession(oldId, newId, entry);

  void loadProjects().then(() => {
    const summary = selectRow(newId)?.querySelector('.session-summary');
    if (summary) el('terminalHeaderName').textContent = summary.textContent;
  });
  void pollActiveSessions();
}

/** How many sessions the grid shows, in its header. */
function showGridCount(): void {
  el('gridViewerCount').textContent = `${gridCards().size} session${gridCards().size !== 1 ? 's' : ''}`;
}

/**
 * A CLI's session that died stays mounted behind an exit banner so the user
 * can read the error it printed (claude / devbox / shell stderr) — without
 * this, a fast-failing pre-launch command tears the terminal down before the
 * error is readable. Cleanup is deferred to openSession, which destroys the
 * closed entry when the user re-clicks the session. The sidebar row stays
 * put too, so there's somewhere to relaunch from.
 */
function keepDeadSession(sessionId: string, entry: OpenEntry | undefined, exitCode: number | null, signal: string | null | undefined): void {
  if (entry) {
    try {
      const reason = signal ? `signal ${signal}` : `code ${exitCode}`;
      entry.terminal.write(`\r\n\x1b[33m── session exited (${reason}) ──\x1b[0m\r\n`);
      if (entry.session.otherCli && !signal) entry.terminal.write(`${CHECK_COMMAND}\r\n`);
    } catch {
      // A terminal already disposed of has nowhere to write it: the clean-up below goes on.
    }
  }
  // A pending session that died never wrote a .jsonl, so loadProjects keeps
  // re-injecting it. Mark it dead so it stops sorting as a running session.
  const pending = pendingSessions.get(sessionId) as PendingEntry | undefined;
  if (pending) pending.exited = true;
  if (app.gridViewActive) showGridCount();
  void pollActiveSessions();
}

/** The terminal of an ended session goes, and the main area leaves it. */
function leaveEndedSession(sessionId: string): void {
  // Run cleanup even if the pane was already detached from the renderer.
  closeForGood(sessionId);
  if (app.gridViewActive) {
    showGridCount();
  } else if (app.activeSessionId === sessionId) {
    setActiveSession(null);
    el('terminalHeader').style.display = 'none';
    el('placeholder').style.display = '';
  }
}

/** The row of a session with nothing to reopen goes from the sidebar. */
function dropSessionRow(sessionId: string, isTerminal: boolean): void {
  pendingSessions.delete(sessionId);
  for (const projList of [app.cachedProjects, app.cachedAllProjects]) {
    for (const proj of projList) {
      proj.sessions = proj.sessions.filter((s) => s.sessionId !== sessionId);
    }
  }
  projectHelpers().removeSessionFromTrees(sessionId);
  sessionMap().delete(sessionId);
  refreshSidebar();
  // The pending marker can outlive the .jsonl by a beat (reconciliation only
  // runs in loadProjects), so re-sync: a session that did write real data
  // gets its row back from the DB rather than vanishing until the next watch.
  if (!isTerminal) void loadProjects();
}

function onProcessExited(sessionId: string, exitCode: number | null, signal: string | null | undefined, userStopped: boolean): void {
  const entry = openSessions.get(sessionId);
  const session = sessionMap().get(sessionId);
  if (entry) entry.closed = true;
  if (endedToBeResumed(sessionId)) return;

  const intentional = wasIntentionalExit({ exitCode, signal, userStopped });
  if (!isShell(session ?? {}) && !intentional) {
    keepDeadSession(sessionId, entry, exitCode, signal);
    return;
  }

  // Everything else — a raw shell that exited and harness sessions the user
  // ended themselves — goes away, including its retained terminal history.
  leaveEndedSession(sessionId);

  // Drop the sidebar row for sessions with nothing to reopen: plain terminals,
  // and Claude sessions still pending (no .jsonl was ever written). A session
  // that produced real data keeps its row and reloads from the DB.
  if (session?.type === 'terminal' || pendingSessions.has(sessionId)) dropSessionRow(sessionId, session?.type === 'terminal');

  void pollActiveSessions();
}

/** Seen elsewhere: a hidden window, a paired phone (session-notices.js). */
function followSeenElsewhere(): void {
  window.api.onWindowVisibility((visible) => {
    app.windowOnScreen = visible;
    // Back on screen with a session open: it is seen, as if just opened.
    if (visible && app.activeSessionId) clearNotifications(app.activeSessionId);
  });

  window.api.onRemoteViewing((sessionIds) => {
    const before = app.remoteViewing;
    app.remoteViewing = new Set(sessionIds);
    // Opening a session on a phone is opening it.
    for (const id of app.remoteViewing) if (!before.has(id)) clearNotifications(id);
  });

  window.api.onRemoteMarkRead((sessionId, read) => {
    if (read) clearUnread(sessionId);
    else markUnread(sessionId);
  });
}

/** What app.js ran at load in lines 313-561: subscribe to every session event of main. */
export function startIpc(): void {
  // --- IPC listeners from main process ---

  window.api.onTerminalData((sessionId, data) => receiveTerminalOutput(sessionId, data));
  window.api.onSessionDetected(onSessionDetected);
  window.api.onSessionForked(onSessionForked);
  window.api.onProcessExited(onProcessExited);

  // --- Terminal notifications (iTerm2 OSC 9 — "needs attention") ---
  window.api.onTerminalNotification((sessionId, message, kind) => onNotice(sessionId, message, kind));

  // --- CLI busy state (OSC 0 title spinner and OSC 9;4 progress detection) ---
  window.api.onCliBusyState((sessionId, busy) => {
    setActivity(sessionId, busy);
  });

  window.api.onCliSubagentState((sessionId, running) => setSubagentActivity(sessionId, running));
  followLiveFigures();
  followSeenElsewhere();
}
