// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who is working: a plain terminal or one waiting at its prompt, and the subagents at work while
// their main agent waits (subagent-activity.ts). The CLI is idle while its agent waits for a
// subagent, so busy alone shows nothing. Moved from main.ts unchanged.

import { present } from '../../common/unknown-values';
import { subagentsDirFor, subagentsRunning } from '../subagent-activity';
import type { HarnessesModule } from '../main-types';

// One sweep for every tracked terminal rather than a timer each. Reading
// `pty.process` costs ~18us, and only a shell that sends no prompt marks is
// read at all, so 50 terminals stay well under a millisecond per sweep.
const TERMINAL_ACTIVITY_INTERVAL_MS = 500;
// Every few seconds, each live Claude session's subagents are read; a change goes
// out as cli-subagent-state, to the window and to the phones.
const SUBAGENT_SWEEP_MS = 3000;

interface SweptSession {
  exited?: boolean;
  isPlainTerminal?: boolean;
  runtime?: string | null;
  realSessionId?: string | null;
  _cliBusy?: boolean;
  _subagentsBusy?: boolean;
  pty: { process?: string; shellInFront?: boolean };
  activity?: {
    needsPoll: () => boolean;
    feedProcess: (name: string | null | undefined, now?: number, shellInFront?: boolean) => boolean | null;
    tick: () => boolean | null;
    state: () => unknown;
  } | null;
}

export interface ActivitySweepDeps<S extends SweptSession> {
  activeSessions: Map<string, S>;
  log: { debug: (message: string) => void };
  emit: (channel: string, ...args: unknown[]) => void;
  getCachedSession: (sessionId: string) => Parameters<HarnessesModule['transcriptPath']>[0] | null | undefined;
  transcriptPath: HarnessesModule['transcriptPath'];
  DEFAULT_HARNESS: string;
}

function createTerminalSweep<S extends SweptSession>({ activeSessions, log, emit }: ActivitySweepDeps<S>) {
  let timer: ReturnType<typeof setInterval> | undefined;

  /** One place to tell the renderer a terminal started or stopped working. */
  function sendTerminalBusy(session: S, sessionId: string, busy: boolean) {
    session._cliBusy = busy;
    log.debug(`[terminal-activity] session=${sessionId} → ${busy ? 'BUSY' : 'IDLE'} ${JSON.stringify(present(session.activity, 'terminal activity').state())}`);
    emit('cli-busy-state', sessionId, busy);
  }

  function sweepTerminalActivity() {
    let tracked = 0;
    for (const [sessionId, session] of activeSessions) {
      if (!session.activity || session.exited) continue;
      tracked++;
      let busy: boolean | null = null;
      if (session.activity.needsPoll()) {
        // A PTY that has just exited throws here rather than returning a name.
        let name: string | null | undefined = null;
        try {
          name = session.pty.process;
        } catch {
          /* it has just exited */
        }
        busy = session.activity.feedProcess(name, Date.now(), session.pty.shellInFront);
      }
      // Ticked either way: a silent command crosses the busy threshold with no
      // output to settle on.
      if (busy === null) busy = session.activity.tick();
      if (busy !== null) sendTerminalBusy(session, sessionId, busy);
    }
    if (tracked === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  }

  /** Started when the first terminal appears, stopped when the last one goes. */
  function startTerminalActivitySweep() {
    if (timer) return;
    timer = setInterval(sweepTerminalActivity, TERMINAL_ACTIVITY_INTERVAL_MS);
    timer.unref();
  }

  return { sendTerminalBusy, startTerminalActivitySweep };
}

/** Only Claude keeps its subagents' transcripts in a folder beside the session's. */
function subagentsAtWork<S extends SweptSession>({ getCachedSession, transcriptPath, DEFAULT_HARNESS }: ActivitySweepDeps<S>, session: S, sessionId: string): boolean {
  if (session.exited || session.isPlainTerminal || (session.runtime || DEFAULT_HARNESS) !== DEFAULT_HARNESS) return false;
  const row = getCachedSession(sessionId);
  if (!row) return false;
  try {
    return subagentsRunning(subagentsDirFor(transcriptPath(row)));
  } catch {
    return false;
  }
}

function sweepSubagentsOf<S extends SweptSession>(deps: ActivitySweepDeps<S>) {
  const { activeSessions, log, emit } = deps;
  return function sweepSubagents() {
    const seen = new Set();
    for (const [key, session] of activeSessions) {
      if (seen.has(session)) continue;
      seen.add(session);
      const sessionId = session.realSessionId || key;
      const running = subagentsAtWork(deps, session, sessionId);
      if (running !== !!session._subagentsBusy) {
        session._subagentsBusy = running;
        log.debug(`[subagents] session=${sessionId} → ${running ? 'WORKING' : 'DONE'}`);
        emit('cli-subagent-state', sessionId, running);
      }
    }
  };
}

export function createActivitySweeps<S extends SweptSession>(deps: ActivitySweepDeps<S>) {
  const terminals = createTerminalSweep(deps);
  const subagentSweepTimer = setInterval(sweepSubagentsOf(deps), SUBAGENT_SWEEP_MS);
  subagentSweepTimer.unref();
  return terminals;
}
