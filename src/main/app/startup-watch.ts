// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A CLI that asks something before it starts (Claude Code: whether a folder is trusted, say) sits at its question with
// no title, no status record and no work. In a session nobody looks at, that would be for good: a Claude session that
// has been quiet for a while without any of them is told of as waiting for the user. A guess from silence, as Claude
// Code says nothing of these questions: it is taken back when the CLI starts after all.

/** How long a CLI that has not started may write nothing. */
export const STARTUP_QUIET_MS = 30_000;
export const STARTUP_WAITING = 'This session has not started. It may be waiting for an answer: open it to look.';

/** Kept on a session until its CLI has started; `raised` once it was told to wait. */
export interface StartupWatch {
  timer?: ReturnType<typeof setTimeout>;
  raised?: boolean;
}

interface StartupSession {
  exited?: boolean;
  realSessionId?: string | null;
  pendingLaunch?: unknown;
  _startup?: StartupWatch;
  _cliStarted?: boolean;
  _cliBusy?: boolean;
  _progressBusy?: boolean;
  _recordsHeard?: boolean;
  _needsAttention?: boolean;
  _statusAttention?: boolean;
}

interface StartupDeps {
  emit(channel: string, ...args: unknown[]): void;
  log: { info(...args: unknown[]): void };
}

/** A title of the CLI's own, a report of its work or its state, or the transcript that gave it its real id. */
function hasStarted(session: StartupSession): boolean {
  if (session._cliStarted || session._cliBusy || session._recordsHeard) return true;
  return session._progressBusy !== undefined || !!(session.pendingLaunch && session.realSessionId);
}

function raise(id: string, session: StartupSession, watch: StartupWatch, deps: StartupDeps): void {
  if (session.exited || hasStarted(session)) return;
  watch.raised = true;
  session._needsAttention = true;
  deps.log.info(`[startup] session=${id} → ATTENTION: quiet, and its CLI has not started`);
  deps.emit('terminal-notification', id, STARTUP_WAITING, 'attention');
}

/** It started: the wait ends, and what it raised is taken back, unless the CLI says itself that it asks. */
function end(id: string, session: StartupSession, watch: StartupWatch, deps: StartupDeps): void {
  delete session._startup;
  if (!watch.raised || session._statusAttention) return;
  session._needsAttention = false;
  deps.emit('terminal-notification', id, '', 'answered');
}

/** Called when a session is wired and after each piece of its output has been read (session-signals.ts). */
export function watchStartup(id: string, session: StartupSession, deps: StartupDeps): void {
  const watch = session._startup;
  if (!watch) return;
  clearTimeout(watch.timer);
  if (hasStarted(session)) {
    end(id, session, watch, deps);
  } else if (!watch.raised) {
    // Under the id it has then: its transcript may have given it another.
    watch.timer = setTimeout(() => raise(session.realSessionId || id, session, watch, deps), STARTUP_QUIET_MS);
    watch.timer.unref();
  }
}
