// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Activity tracking: which sessions are busy, which finished while nobody
// looked (unread), which asked for something (needs you), what a subagent is
// doing, and the notices that outlive the app.
//
// Was legacy app.js lines 136-312 and setSubagentActivity (530-536) (R22a).
// The state it works on (attentionSessions, responseReadySessions,
// sessionBusyState, sessionSubagentState, sessionEventTimes, windowOnScreen,
// remoteViewing, activeSessionId, activePtyIds) is state.ts's.
//
// refreshProjectViews comes from the project page; hideSessionHoverPreview and
// updateProjectStatusDots are the project helpers' (projectHelpers()).
import type { AppSession } from './state';
import { queryAllInPage } from '../../views/sidebar/page-lookups';
import { tellBusyChange } from './busy-changes';
import { SESSION_NOTICES_KEY, app, attentionSessions, projectWindow, responseReadySessions, sessionBusyState, sessionEventTimes, sessionMap, sessionSubagentState, sessionWindow } from './state';
import { activityPage } from './seams';
import { projectHelpers } from '../../views/projects/helpers-island';
import type { SessionAwaiting, SessionBackground } from '../../../../shared/src/remote/dto';
import { holdsItsEnd, isAwaiting, isHeard, setSessionAwaiting } from '../../state/session-awaiting';

// --- Activity tracking ---
//
// Activity is determined by two signals:
//   1. OSC 0 spinner (authoritative: Claude CLI prefixes the title with a
//      braille or half-circle spinner frame)
//   2. Noise-filtered terminal output (fallback: non-noise, non-TUI-repaint data)
//
// Both feed into setActivity(sessionId, active):
//   active=true  → cli-busy (spinner dot)
//   active=false → response-ready if not focused (terminal state until user clicks)
// OSC 0 idle signal is the authoritative source for marking sessions as idle.
//
// Who is looking (isSessionSeen): the open session counts only while the
// window is on screen, and a paired phone can have a session open too.
// (windowOnScreen and remoteViewing: state.ts.)

// Unread and needs-you outlive the app. A session that finished, or asked for
// something, while you were away still says so after a restart; only opening
// it (or Mark as read) clears it. Busy is not saved: nothing is running yet.
// (SESSION_NOTICES_KEY: state.ts.)

// When something last happened to a session that is worth moving it for: a
// new session started, a turn finished, or the CLI asked for something.
// Opening or resuming a session does not count, so the list holds still under
// a click. Not persisted: every event coincides with a transcript write, so
// after a restart the transcript's own last-message time says the same thing.
// (sessionEventTimes: state.ts.)

export function bumpSessionEvent(sessionId: string): void {
  if (!sessionId) return;
  sessionEventTimes.set(sessionId, Date.now());
  saveSessionNotices();
  activityPage.routing.refreshProjectViews({ reason: 'sessions' });
}

/**
 * The time to sort a session by: the later of its last event and the
 * transcript's last message. A working session rewrites its transcript
 * constantly, so while the CLI is busy the session keeps the time it had when
 * the turn began (frozen in setActivity); the turn ending moves it.
 */
export function sessionEventTime(session: AppSession): number {
  const id = session.sessionId;
  const known = sessionEventTimes.get(id) || 0;
  const t = new Date(session.modified ?? Number.NaN).getTime();
  const modified = Number.isFinite(t) ? t : 0;
  if (known && sessionBusyState.get(id) === true) return known;
  return Math.max(known, modified);
}

export function sessionNotices(): { ready: string[]; attention: string[] } {
  // Ids of sessions that no longer exist cost nothing but should not pile up.
  const cap = (set: Set<string>): string[] => [...set].slice(-200);
  return { ready: cap(responseReadySessions), attention: cap(attentionSessions) };
}

export function saveSessionNotices(): void {
  // The marks belong to the main window, which has the sessions.
  if (projectWindow() || sessionWindow()) return;
  const notices = sessionNotices();
  try {
    localStorage.setItem(SESSION_NOTICES_KEY, JSON.stringify(notices));
  } catch {
    // Storage that refuses: the marks are not there after a restart, and the phones are still told below.
  }
  // Paired phones show the same marks; main only passes on real changes.
  window.api.publishSessionNotices(notices);
}

/** Moves what `map` holds under `oldId` to `newId`. */
function moveEntry<V>(map: Map<string, V>, oldId: string, newId: string): void {
  const value = map.get(oldId);
  if (value === undefined) return;
  map.set(newId, value);
  map.delete(oldId);
}

// Some CLIs (notably Codex) start under a temporary ID and are re-keyed once
// their transcript appears. Activity often begins before that detection, so it
// must move with the rest of the session or the eventual idle event will have
// no matching busy state to transition from.
export function rekeySessionActivity(oldId: string, newId: string): void {
  if (oldId === newId) return;

  if (attentionSessions.delete(oldId)) attentionSessions.add(newId);
  if (responseReadySessions.delete(oldId)) responseReadySessions.add(newId);
  moveEntry(sessionBusyState, oldId, newId);
  moveEntry(sessionSubagentState, oldId, newId);
  if (app.activePtyIds.delete(oldId)) app.activePtyIds.add(newId);
  moveEntry(sessionEventTimes, oldId, newId);
  saveSessionNotices();
}

// A session row can be on screen twice: under its folder in the Sessions tab
// and in a project's pane or track card. State classes go to every copy.
export function forEachSessionItem(sessionId: string, fn: (item: Element) => void): void {
  queryAllInPage(`.session-item[data-session-id="${sessionId}"], .pane-session[data-session-id="${sessionId}"]`).forEach((item) => fn(item));
}

// Someone is looking at this session, so a turn ending or a question does not
// mark it: open in the window while the window is on screen, or open on a phone.
export function isSessionSeen(sessionId: string): boolean {
  return (sessionId === app.activeSessionId && app.windowOnScreen) || app.remoteViewing.has(sessionId);
}

/** Pins the row of a session whose turn is starting where it is until the turn ends. */
function pinRow(sessionId: string): void {
  const session = sessionMap().get(sessionId);
  if (session) sessionEventTimes.set(sessionId, sessionEventTime(session));
}

/** A turn ended: the row moves, and the session is response-ready if the user isn't looking at it and it awaits nothing more, or answered the user. */
function endTurn(sessionId: string): void {
  bumpSessionEvent(sessionId);
  if (!isSessionSeen(sessionId) && !holdsItsEnd(sessionId)) responseReadySessions.add(sessionId);
}

// Central activity dispatcher
export function setActivity(sessionId: string, active: boolean): void {
  const wasActive = sessionBusyState.get(sessionId) || false;
  const starts = active && !wasActive;
  // A new turn clears the previous unread response. Repeated busy signals
  // during that turn preserve a manual "Mark as unread" reminder.
  if (starts && responseReadySessions.has(sessionId)) {
    responseReadySessions.delete(sessionId);
  }

  sessionBusyState.set(sessionId, active);
  tellBusyChange();
  if (active) projectHelpers().hideSessionHoverPreview(sessionId);
  // After the state is set: the time pinned is that of a session at work.
  if (starts) pinRow(sessionId);
  if (wasActive && !active) endTurn(sessionId);

  // Activity and unread are independent: a reminder must not stop the spinner.
  forEachSessionItem(sessionId, (item) => {
    item.classList.toggle('cli-busy', active);
    item.classList.toggle('response-ready', responseReadySessions.has(sessionId));
  });
  // The Projects tab rolls working / finished / needs-you up onto its rows.
  projectHelpers().updateProjectStatusDots();
  saveSessionNotices();
}

export function clearUnread(sessionId: string): void {
  responseReadySessions.delete(sessionId);
  forEachSessionItem(sessionId, (item) => item.classList.remove('response-ready'));
  projectHelpers().updateProjectStatusDots();
  saveSessionNotices();
}

// User-initiated reminder; it does not change what the process is doing.
export function markUnread(sessionId: string): void {
  if (responseReadySessions.has(sessionId)) return;
  responseReadySessions.add(sessionId);
  forEachSessionItem(sessionId, (item) => item.classList.add('response-ready'));
  projectHelpers().updateProjectStatusDots();
  saveSessionNotices();
}

export function clearNotifications(sessionId: string): void {
  // Opening a session is not an event: the row stays where it is so the
  // list does not reshuffle under the pointer.
  clearUnread(sessionId);
  clearAttention(sessionId);
}

/** The session waits for the user no more. */
export function clearAttention(sessionId: string): void {
  attentionSessions.delete(sessionId);
  tellBusyChange();
  forEachSessionItem(sessionId, (item) => item.classList.remove('needs-attention'));
  projectHelpers().updateProjectStatusDots();
  saveSessionNotices();
}
// Terminal themes, utils (cleanDisplayName, formatDate, escapeHtml, shellEscape)
// are in terminal/terminal-themes.ts and ui/utils.ts.

// Terminal key bindings, write buffering, isAtBottom, safeFit, fitAndScroll → terminal/terminal-manager.ts

/**
 * A subagent started or stopped working for this session. Its rows show a
 * second spinner, in the grey of the session counts, while the main agent
 * waits; it says nothing about unread, which only the main agent's turn sets.
 */
export function setSubagentActivity(sessionId: string, running: boolean | undefined): void {
  if (running) sessionSubagentState.set(sessionId, true);
  else sessionSubagentState.delete(sessionId);
  tellBusyChange();
  forEachSessionItem(sessionId, (item) => item.classList.toggle('subagent-busy', !!running));
  projectHelpers().updateProjectStatusDots();
}

/** What `sessionId` awaits is shown on every copy of its row. */
function showAwaiting(sessionId: string, awaiting: SessionAwaiting | null, background: SessionBackground | null): void {
  const was = isAwaiting(sessionId);
  setSessionAwaiting(sessionId, awaiting, background);
  if (was === !!awaiting) return;
  tellBusyChange();
  forEachSessionItem(sessionId, (item) => item.classList.toggle('session-awaiting', !!awaiting));
  projectHelpers().updateProjectStatusDots();
}

/**
 * What main says a session awaits. One that awaits nothing more and has not gone back to work has finished only now:
 * its turn ended before, and was no end (endTurn).
 */
export function setAwaiting(sessionId: string, awaiting: SessionAwaiting | null, background: SessionBackground | null): void {
  const hasEnded = isAwaiting(sessionId) && !awaiting && !sessionBusyState.get(sessionId);
  showAwaiting(sessionId, awaiting, background);
  if (hasEnded && !isSessionSeen(sessionId)) markUnread(sessionId);
}

/** What the window finds when it loads, unless an event already said something newer. */
export function seedAwaiting(sessionId: string, { awaiting, background }: { awaiting?: SessionAwaiting; background?: SessionBackground }): void {
  if (!isHeard(sessionId)) showAwaiting(sessionId, awaiting ?? null, background ?? null);
}

/** Its process is over, and what it awaited with it: that is no turn that ended. */
export const endAwaiting = (sessionId: string): void => showAwaiting(sessionId, null, null);

/** Every top-level function of this range, for the tests' page globals (testing/page-names/app/shell/install.ts). */
export const globals = {
  bumpSessionEvent,
  sessionEventTime,
  sessionNotices,
  saveSessionNotices,
  forEachSessionItem,
  isSessionSeen,
  setActivity,
  clearUnread,
  markUnread,
  clearNotifications,
  setSubagentActivity,
};

/** Puts back the marks saved by the run before. */
function restoreNotices(): void {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_NOTICES_KEY) || 'null') as { ready?: string[]; attention?: string[] } | null;
    for (const id of saved?.ready || []) responseReadySessions.add(id);
    for (const id of saved?.attention || []) attentionSessions.add(id);
  } catch {
    // Nothing saved that can be read: no marks.
  }
}

/** What app.js ran at load in lines 136-312, in order: restore the saved notices, tell main about them. */
export function startActivity(): void {
  restoreNotices();
  if (!projectWindow() && !sessionWindow()) window.api.publishSessionNotices(sessionNotices());
}
