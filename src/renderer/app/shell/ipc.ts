// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The IPC listeners of sessions: terminal output into the write buffers, a
// session detected or forked (re-keyed everywhere), a process that exited,
// terminal notifications (needs you), the CLI's busy state, subagents, window
// visibility, and what a paired phone is looking at or marked read.
//
// Was legacy app.js lines 313-561 without setSubagentActivity (R22a; that one
// is activity.ts). No functions of its own: everything runs in startIpc().
//
// The state (activeSessionId, openSessions, ...) is state.ts's; the other
// modules' functions are imported (R23c). rekeyProjectSessionState,
// removeSessionFromTrees and updateProjectStatusDots are the project helpers'
// (projectHelpers()).
import type { PendingSession } from './state';
import { queryInPage, queryAllInPage } from '../../views/sidebar/page-lookups';
import { app, attentionSessions, el, openSessions, pendingSessions, sessionMap, sessionSubagentState } from './state';
import { bumpSessionEvent, clearAttention, clearNotifications, clearUnread, isSessionSeen, markUnread, rekeySessionActivity, setActivity, setSubagentActivity } from './activity';
import { setActiveSession } from './core';
import { pollActiveSessions } from './running';
import { rekeySessionContext, seedSessionContext, setSessionContext } from '../../state/session-context';
import { rekeySessionQuiet, seedSessionQuiet, setSessionQuiet } from '../../state/session-quiet';
import { refreshSidebar } from './sidebar-controls';
import { destroySession, rekeyTerminalHistory, wasIntentionalExit } from '../../terminal/terminal-manager';
import { moveTerminalOutput, receiveTerminalOutput } from '../../terminal/terminal-output';
import { dropChatDraft, rekeyChatDraft } from '../../views/chat/chat-drafts';
import { forgetStale, isRestarting } from '../../views/project-env/stale-store';
import { rekeyFilePanelState } from '../../views/files/file-panel';
import { loadProjects } from './projects';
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
  if (kind === 'answered') { clearAttention(sessionId); return; }
  if (kind === 'attention' && !isSessionSeen(sessionId)) {
    attentionSessions.add(sessionId);
    bumpSessionEvent(sessionId);
    // The same session can be on screen in both tabs.
    queryAllInPage(`.session-item[data-session-id="${sessionId}"]`).forEach(item => item.classList.add('needs-attention'));
    projectHelpers().updateProjectStatusDots();
  } else if (kind === 'idle') {
    // A completion notification is authoritative even if a quick turn never
    // produced a busy frame, or its busy state arrived under a temporary ID.
    // Active sessions are already being viewed, so they only need to go idle.
    setActivity(sessionId, false);
    if (!isSessionSeen(sessionId)) markUnread(sessionId);
  }

  // Show in header if active
  if (sessionId === app.activeSessionId && el('terminalHeaderPtyTitle')) {
    el('terminalHeaderPtyTitle').textContent = message;
    el('terminalHeaderPtyTitle').style.display = '';
  }
}

/** Its subagents, its context and its silence went with its process. */
function endLiveFigures(sessionId: string): void {
  if (sessionSubagentState.has(sessionId)) setSubagentActivity(sessionId, false);
  setSessionContext(sessionId, null);
  setSessionQuiet(sessionId, null);
}

/**
 * What every ended process takes with it. True when it was stopped to be resumed at once (StaleSessions.tsx):
 * its terminal, its row and what is typed in its Chat then stay.
 */
function endedToBeResumed(sessionId: string): boolean {
  endLiveFigures(sessionId);
  forgetStale(sessionId);
  if (!isRestarting(sessionId)) return false;
  void pollActiveSessions();
  return true;
}

/** They are shown even for a session this window has no terminal of. */
function rekeyLiveFigures(oldId: string, newId: string): void {
  rekeySessionContext(oldId, newId);
  rekeySessionQuiet(oldId, newId);
}

/** What main says of the live sessions, and what was already known when this window loaded. */
function followLiveFigures(): void {
  window.api.onSessionContext(setSessionContext);
  window.api.onSessionQuiet(setSessionQuiet);
  window.api.getSessionStates?.().then(states => {
    for (const state of states || []) {
      if (state.subagents) setSubagentActivity(state.sessionId, true);
      if (state.context) seedSessionContext(state.sessionId, state.context);
      if (state.quiet) seedSessionQuiet(state.sessionId, state.quiet);
    }
  }).catch(() => {});
}

/** What app.js ran at load in lines 313-561: subscribe to every session event of main. */
export function startIpc(): void {
  // --- IPC listeners from main process ---

  window.api.onTerminalData((sessionId, data) => receiveTerminalOutput(sessionId, data));

  window.api.onSessionDetected((tempId, realId) => {
    rekeyLiveFigures(tempId, realId);
    const entry = openSessions.get(tempId);
    if (!entry) return;

    entry.session.sessionId = realId;
    if (app.activeSessionId === tempId) setActiveSession(realId);
    rekeySessionActivity(tempId, realId);
    rekeyTerminalHistory(tempId, realId);
    moveTerminalOutput(tempId, realId);
    rekeyChatDraft(tempId, realId);
    projectHelpers().rekeyProjectSessionState(tempId, realId);

    // Re-key in openSessions
    openSessions.delete(tempId);
    openSessions.set(realId, entry);

    // Re-key file panel state for the new session ID
    rekeyFilePanelState(tempId, realId);

    // Re-key the pending entry so the sidebar row survives until the DB has real
    // data. Without this the temp id keeps being re-injected by loadProjects and
    // the session appears twice.
    const pendingEntry = pendingSessions.get(tempId) as PendingEntry | undefined;
    pendingSessions.delete(tempId);
    if (pendingEntry) {
      pendingEntry.sessionId = realId;
      pendingSessions.set(realId, pendingEntry);
    }
    sessionMap().delete(tempId);
    sessionMap().set(realId, entry.session);

    el('terminalHeaderId').textContent = realId;

    // Refresh sidebar to show the new session, then select it
    loadProjects().then(() => {
      const item = queryInPage(`[data-session-id="${realId}"]`);
      if (item) {
        queryAllInPage('.session-item.active').forEach(node => node.classList.remove('active'));
        item.classList.add('active');
      }
    });
    void pollActiveSessions();
  });

  window.api.onSessionForked((oldId, newId) => {
    rekeyLiveFigures(oldId, newId);
    const entry = openSessions.get(oldId);
    if (!entry) return;

    entry.session.sessionId = newId;
    if (app.activeSessionId === oldId) setActiveSession(newId);
    rekeySessionActivity(oldId, newId);
    rekeyTerminalHistory(oldId, newId);
    moveTerminalOutput(oldId, newId);
    rekeyChatDraft(oldId, newId);
    projectHelpers().rekeyProjectSessionState(oldId, newId);

    openSessions.delete(oldId);
    openSessions.set(newId, entry);

    // Re-key file panel state for the new session ID
    rekeyFilePanelState(oldId, newId);

    // Re-key pending session to newId so sidebar item persists until DB has real data
    const pendingEntry = pendingSessions.get(oldId) as PendingEntry | undefined;
    pendingSessions.delete(oldId);
    if (pendingEntry) {
      pendingEntry.sessionId = newId;
      pendingSessions.set(newId, pendingEntry);
    }
    sessionMap().delete(oldId);
    sessionMap().set(newId, entry.session);

    el('terminalHeaderId').textContent = newId;

    loadProjects().then(() => {
      const item = queryInPage(`[data-session-id="${newId}"]`);
      if (item) {
        queryAllInPage('.session-item.active').forEach(node => node.classList.remove('active'));
        item.classList.add('active');
        const summary = item.querySelector('.session-summary');
        if (summary) el('terminalHeaderName').textContent = summary.textContent;
      }
    });
    void pollActiveSessions();
  });

  window.api.onProcessExited((sessionId, exitCode, signal, userStopped) => {
    const entry = openSessions.get(sessionId);
    const session = sessionMap().get(sessionId);
    if (entry) entry.closed = true;
    if (endedToBeResumed(sessionId)) return;

    const intentional = wasIntentionalExit({ exitCode, signal, userStopped });

    // A Claude session that died stays mounted behind an exit banner so the user
    // can read the error it printed (claude / devbox / shell stderr) — without
    // this, a fast-failing pre-launch command tears the terminal down before the
    // error is readable. Cleanup is deferred to openSession, which destroys the
    // closed entry when the user re-clicks the session. The sidebar row stays
    // put too, so there's somewhere to relaunch from.
    if (session?.type !== 'terminal' && !intentional) {
      if (entry) {
        try {
          const reason = signal ? `signal ${signal}` : `code ${exitCode}`;
          entry.terminal.write(`\r\n\x1b[33m── session exited (${reason}) ──\x1b[0m\r\n`);
        } catch {}
      }
      // A pending session that died never wrote a .jsonl, so loadProjects keeps
      // re-injecting it. Mark it dead so it stops sorting as a running session.
      const pending = pendingSessions.get(sessionId) as PendingEntry | undefined;
      if (pending) pending.exited = true;
      if (app.gridViewActive) {
        el('gridViewerCount').textContent = gridCards().size + ' session' + (gridCards().size !== 1 ? 's' : '');
      }
      void pollActiveSessions();
      return;
    }

    // Everything else — a raw shell that exited and harness sessions the user
    // ended themselves — goes away, including its retained terminal history.
    // Run cleanup even if the pane was already detached from the renderer.
    closeForGood(sessionId);
    if (app.gridViewActive) {
      el('gridViewerCount').textContent = gridCards().size + ' session' + (gridCards().size !== 1 ? 's' : '');
    } else if (app.activeSessionId === sessionId) {
      setActiveSession(null);
      el('terminalHeader').style.display = 'none';
      el('placeholder').style.display = '';
    }

    // Drop the sidebar row for sessions with nothing to reopen: plain terminals,
    // and Claude sessions still pending (no .jsonl was ever written). A session
    // that produced real data keeps its row and reloads from the DB.
    if (session?.type === 'terminal' || pendingSessions.has(sessionId)) {
      pendingSessions.delete(sessionId);
      for (const projList of [app.cachedProjects, app.cachedAllProjects]) {
        for (const proj of projList) {
          proj.sessions = proj.sessions.filter(s => s.sessionId !== sessionId);
        }
      }
      projectHelpers().removeSessionFromTrees(sessionId);
      sessionMap().delete(sessionId);
      refreshSidebar();
      // The pending marker can outlive the .jsonl by a beat (reconciliation only
      // runs in loadProjects), so re-sync: a session that did write real data
      // gets its row back from the DB rather than vanishing until the next watch.
      if (session?.type !== 'terminal') void loadProjects();
    }

    void pollActiveSessions();
  });

  // --- Terminal notifications (iTerm2 OSC 9 — "needs attention") ---
  window.api.onTerminalNotification((sessionId, message, kind) => onNotice(sessionId, message, kind));

  // --- CLI busy state (OSC 0 title spinner and OSC 9;4 progress detection) ---
  window.api.onCliBusyState((sessionId, busy) => {
    setActivity(sessionId, busy);
  });

  window.api.onCliSubagentState((sessionId, running) => setSubagentActivity(sessionId, running));
  followLiveFigures();

  // --- Seen elsewhere: a hidden window, a paired phone (session-notices.js) ---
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
