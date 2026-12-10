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
import type { TerminalWriteBuffer } from '../../terminal/terminal-manager';
import type { AppProject, AppSession, OpenSessionEntry, PendingSession } from './state';
import { queryInPage, queryAllInPage } from '../../views/sidebar/page-lookups';
import { app, attentionSessions, el, openSessions, pendingSessions, sessionMap, sessionSubagentState } from './state';
import { bumpSessionEvent, clearNotifications, clearUnread, isSessionSeen, markUnread, rekeySessionActivity, setActivity, setSubagentActivity } from './activity';
import { setActiveSession } from './core';
import { pollActiveSessions } from './running';
import { refreshSidebar } from './sidebar-controls';
import { ESC_SYNC_END, ESC_SYNC_START, SYNC_BUFFER_TIMEOUT, destroySession, flushTerminalBuffer, rekeyTerminalHistory, scheduleFlush, terminalWriteBuffers, wasIntentionalExit } from '../../terminal/terminal-manager';
import { rekeyFilePanelState } from '../../views/files/file-panel';
import { loadProjects } from './projects';
import { gridCards } from '../../views/grid/grid-view';
import { projectHelpers } from '../../views/projects/helpers-island';


/** An openSessions entry (the fields the listeners read). */
interface OpenEntry {
  session: AppSession;
  closed?: boolean;
  terminal: { write(data: string): void };
}

/** A pending session as the listeners touch it. */
type PendingEntry = PendingSession & { sessionId?: string; exited?: boolean };

function openEntry(sessionId: string): OpenEntry | undefined {
  return openSessions.get(sessionId) as unknown as OpenEntry | undefined;
}

/** Every top-level function of this range, for the tests' page globals (none: the listeners are started by startIpc). */
export const globals = {};

/** What app.js ran at load in lines 313-561: subscribe to every session event of main. */
export function startIpc(): void {
  // --- IPC listeners from main process ---

  window.api.onTerminalData((sessionIdArg, dataArg) => {
    const sessionId = sessionIdArg as string;
    const data = dataArg as string;
    const entry = openSessions.get(sessionId);
    if (entry) {
      let buf = terminalWriteBuffers.get(sessionId);
      if (!buf) {
        buf = { chunks: [], syncDepth: 0, rafId: 0, timerId: 0 };
        terminalWriteBuffers.set(sessionId, buf);
      }
      buf.chunks.push(data);

      // Track sync start/end nesting
      if (data.includes(ESC_SYNC_START)) buf.syncDepth++;
      if (data.includes(ESC_SYNC_END)) buf.syncDepth = Math.max(0, buf.syncDepth - 1);

      if (buf.syncDepth > 0) {
        // Inside a synchronized update — keep buffering.
        // Set a safety timeout so we never hold data forever.
        cancelAnimationFrame(buf.rafId);
        if (!buf.timerId) {
          buf.timerId = setTimeout(() => flushTerminalBuffer(sessionId), SYNC_BUFFER_TIMEOUT);
        }
      } else {
        // Not in a sync block (or sync just ended) — flush on next frame.
        clearTimeout(buf.timerId);
        buf.timerId = 0;
        scheduleFlush(sessionId, buf);
      }
    }
  });

  window.api.onSessionDetected((tempIdArg, realIdArg) => {
    const tempId = tempIdArg as string;
    const realId = realIdArg as string;
    const entry = openEntry(tempId);
    if (!entry) return;

    entry.session.sessionId = realId;
    if (app.activeSessionId === tempId) setActiveSession(realId);
    rekeySessionActivity(tempId, realId);
    rekeyTerminalHistory(tempId, realId);
    projectHelpers().rekeyProjectSessionState(tempId, realId);

    // Re-key in openSessions
    openSessions.delete(tempId);
    openSessions.set(realId, entry as unknown as OpenSessionEntry);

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
    pollActiveSessions();
  });

  window.api.onSessionForked((oldIdArg, newIdArg) => {
    const oldId = oldIdArg as string;
    const newId = newIdArg as string;
    const entry = openEntry(oldId);
    if (!entry) return;

    entry.session.sessionId = newId;
    if (app.activeSessionId === oldId) setActiveSession(newId);
    rekeySessionActivity(oldId, newId);
    rekeyTerminalHistory(oldId, newId);
    projectHelpers().rekeyProjectSessionState(oldId, newId);

    openSessions.delete(oldId);
    openSessions.set(newId, entry as unknown as OpenSessionEntry);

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
    pollActiveSessions();
  });

  window.api.onProcessExited((sessionIdArg, exitCodeArg, signalArg, userStoppedArg) => {
    const sessionId = sessionIdArg as string;
    const exitCode = exitCodeArg as number | null;
    const signal = signalArg as string | null | undefined;
    const userStopped = userStoppedArg as boolean;
    // Its subagents went with it.
    if (sessionSubagentState.has(sessionId)) setSubagentActivity(sessionId, false);
    const entry = openEntry(sessionId);
    const session = sessionMap().get(sessionId);
    if (entry) entry.closed = true;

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
      pollActiveSessions();
      return;
    }

    // Everything else — a raw shell that exited and harness sessions the user
    // ended themselves — goes away, including its retained terminal history.
    // Run cleanup even if the pane was already detached from the renderer.
    destroySession(sessionId);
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
      if (session?.type !== 'terminal') loadProjects();
    }

    pollActiveSessions();
  });

  // --- Terminal notifications (iTerm2 OSC 9 — "needs attention") ---
  window.api.onTerminalNotification((sessionIdArg, messageArg, kind) => {
    const sessionId = sessionIdArg as string;
    const message = messageArg as string;
    // `kind` is classified by the session's harness in main, since the wording is
    // per-CLI: Claude says "needs your permission to use {tool}", codex says
    // "Approval requested: <command>".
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
  });

  // --- CLI busy state (OSC 0 title spinner and OSC 9;4 progress detection) ---
  window.api.onCliBusyState((sessionId, busy) => {
    setActivity(sessionId as string, busy as boolean);
  });

  window.api.onCliSubagentState((sessionId, running) => setSubagentActivity(sessionId as string, running as boolean));
  // Subagents already at work when this window loads.
  window.api.getSessionStates?.().then(statesArg => {
    const states = statesArg as { sessionId: string; subagents?: unknown }[] | null | undefined;
    for (const state of states || []) if (state.subagents) setSubagentActivity(state.sessionId, true);
  }).catch(() => {});

  // --- Seen elsewhere: a hidden window, a paired phone (session-notices.js) ---
  window.api.onWindowVisibility((visible) => {
    app.windowOnScreen = visible as boolean;
    // Back on screen with a session open: it is seen, as if just opened.
    if (visible && app.activeSessionId) clearNotifications(app.activeSessionId);
  });

  window.api.onRemoteViewing((sessionIds) => {
    const before = app.remoteViewing;
    app.remoteViewing = new Set(sessionIds as string[]);
    // Opening a session on a phone is opening it.
    for (const id of app.remoteViewing) if (!before.has(id)) clearNotifications(id);
  });

  window.api.onRemoteMarkRead((sessionId, read) => {
    if (read) clearUnread(sessionId as string);
    else markUnread(sessionId as string);
  });
}
