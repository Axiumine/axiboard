// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A wait for live sessions to be done (session-control-live.ts).
//
// An OpenCode session's terminal can miss a subagent's work or question, and
// its agent runs in OpenCode's service: a wait for "idle" also asks the service
// (agentState, design 5c) before it calls such a session done.

import type { SessionAwaiting } from '../../shared/src/remote/dto';
import { awaitedText } from '../../shared/src/session-awaiting-text';
import type { AgentAnswer, AwaitingNote, FollowedSession, LiveSessionsOptions, Look, SessionStateName, Timer, WaitOptions, WaitResult } from './session-control-live-types';

// How soon the service is asked again when it said that a session works, or did not answer.
const AGENT_RECHECK_MS = 2000;

const IN_CIRCLE = 'It was waiting for a session that waits for it in turn: neither would have gone on.';

/** What a session waits for, for the tools: without the names of the sessions, which the caller may not read. */
export const awaitingNote = (awaiting: SessionAwaiting): Omit<AwaitingNote, 'sessionId'> => ({ for: awaitedText(awaiting, Date.now(), false), until: new Date(awaiting.until).toISOString() });

/**
 * A session as the one that waits for it has it: when the two are in a circle, what would hold the caller for ever is
 * done for it. For any other it still waits, as the circle opens by itself once one of its calls returns.
 */
const seenBy = <T extends Look>(isInCircle: boolean, session: T): T & { note?: string } => (isInCircle && session.inCircle && session.state === 'awaiting' ? { ...session, state: 'idle', note: IN_CIRCLE } : session);

/** Is a session, as `look` sees it, what a wait is for? A question asked before any work is not. */
function isDone({ state, hasWorked }: Look, until: string | undefined): boolean {
  if (state === 'exited' || state === 'closed') return true;
  return until === 'idle' && hasWorked && (state === 'idle' || state === 'waiting');
}

/** Does a wait for this ask the service about a session in this state? */
const asksService = (until: string | undefined, state: SessionStateName): boolean => until === 'idle' && (state === 'idle' || state === 'waiting');

/**
 * The service's answer applied to what the terminal says, for a wait: the
 * session as done, or null while it is not. Null from the service (no service
 * at all) leaves the terminal to say it; an error is never idle.
 */
function withAgent<T extends { state: SessionStateName }>(answer: AgentAnswer, seen: T): T | null {
  if (answer === null || answer === 'idle') return seen;
  if (answer === 'waiting') return { ...seen, state: 'waiting' };
  return null;
}

export type WaitSources = { [K in 'liveState' | 'agentState' | 'setTimer' | 'clearTimer']: NonNullable<LiveSessionsOptions[K]> };

/** What the live sessions give a wait. `rechecks`: one function for each wait in progress, given the session an event is about. */
export interface WaitSessions {
  follow: (id: string) => FollowedSession;
  look: (id: string) => Look;
  rechecks: Set<(changedId?: string | null) => void>;
}

/** What one wait knows of the service. */
interface Asked {
  answers: Map<string, { answer?: Exclude<AgentAnswer, undefined> }>; // current id → { answer } from the service since its last event; no answer while asked
  later: Set<Timer>; // the timers that ask again
  isOver: boolean;
}

/** Ask the service about a session the terminal calls done. False when it does not cover it. */
function askService({ agentState, setTimer }: WaitSources, asked: Asked, sessionId: string, recheck: () => void): boolean {
  const { answers, later } = asked;
  const asking = agentState(sessionId);
  if (!asking) return false;
  const entry: { answer?: Exclude<AgentAnswer, undefined> } = {};
  answers.set(sessionId, entry);
  void Promise.resolve(asking)
    .catch(() => 'unknown')
    .then((answer) => {
      if (asked.isOver || answers.get(sessionId) !== entry) return;
      entry.answer = answer ?? null;
      if (!withAgent(entry.answer, { state: 'idle' })) {
        const timer = setTimer(() => {
          later.delete(timer);
          if (answers.get(sessionId) === entry) answers.delete(sessionId);
          recheck();
        }, AGENT_RECHECK_MS);
        later.add(timer);
      }
      recheck();
    });
  return true;
}

/** What OpenCode's service has said during one wait; `recheck` is called on each answer. */
function createServiceCheck(sources: WaitSources, until: string | undefined, recheck: () => void) {
  const { liveState, agentState, clearTimer } = sources;
  const asked: Asked = { answers: new Map(), later: new Set(), isOver: false };

  /**
   * A session the terminal calls done, as the service sees it: done, or null.
   * At the end of the time no answer is waited for: one the service covers
   * and has not confirmed is pending.
   */
  function confirmed<T extends Look & { sessionId: string }>(session: T, isFinal: boolean): T | null {
    if (!asksService(until, session.state) || liveState(session.sessionId)?.confirming) return session;
    const known = asked.answers.get(session.sessionId);
    if (known) return 'answer' in known ? withAgent(known.answer, session) : null;
    if (!isFinal) return askService(sources, asked, session.sessionId, recheck) ? null : session;
    const asking = agentState(session.sessionId);
    if (asking) Promise.resolve(asking).catch(() => {}); // too late to wait for
    return asking ? null : session;
  }

  return {
    confirmed,
    /** A session's event: what the service said before it is not what it does now. */
    forget: (sessionId: string): void => {
      asked.answers.delete(sessionId);
    },
    stop: (): void => {
      asked.isOver = true;
      for (const asking of asked.later) clearTimer(asking);
    },
  };
}

type ServiceCheck = ReturnType<typeof createServiceCheck>;

interface Checked {
  look: WaitSessions['look'];
  until: string | undefined;
  caller: FollowedSession | undefined;
  service: ServiceCheck;
}

/** Where the sessions of a wait are now. */
function checkWait(targets: FollowedSession[], { look, until, caller, service }: Checked, isFinal: boolean): WaitResult {
  const currentIds = [...new Set(targets.map((target) => target.id))];
  const isInCircle = !!caller && !!look(caller.id).inCircle;
  const sessions = currentIds.map((sessionId) => seenBy(isInCircle, { sessionId, ...look(sessionId) }));
  const done = sessions
    .filter((session) => isDone(session, until))
    .map((session) => service.confirmed(session, isFinal))
    .filter((session): session is NonNullable<typeof session> => Boolean(session));
  const isDoneId = new Set(done.map((session) => session.sessionId));
  const pending = sessions.filter((session) => !isDoneId.has(session.sessionId));
  const awaiting = pending.flatMap(({ sessionId, state, awaiting: what }) => (state === 'awaiting' && what ? [{ sessionId, ...awaitingNote(what) }] : []));
  return {
    done: done.map(({ sessionId, state, note }) => ({ sessionId, state, ...(note && { note }) })),
    pending: pending.map((session) => session.sessionId),
    timedOut: done.length === 0,
    ...(awaiting.length && { awaiting }),
  };
}

/** Ends a wait once: with a result that is enough, with the error of a check, or with null when it is aborted. */
function createEnding(check: (isFinal: boolean) => WaitResult, release: () => void, { resolve, reject }: { resolve: (result: WaitResult | null) => void; reject: (err: unknown) => void }) {
  let isOver = false;
  const end = <T>(settle: (value: T) => void, value: T): void => {
    isOver = true;
    release();
    settle(value);
  };
  return {
    // An error ends this wait only: it must not reach the event or the timer.
    endIf: (isOverNow: (result: WaitResult) => boolean, isFinal = false): void => {
      if (isOver) return;
      try {
        const result = check(isFinal);
        if (isOverNow(result)) end(resolve, result);
      } catch (err) {
        end(reject, err);
      }
    },
    abort: (): void => {
      end(resolve, null);
    },
  };
}

/**
 * Wait until at least one of these sessions is done, or the time is up:
 * { done: [{ sessionId, state }], pending: [id], timedOut }, with current ids
 * and each session once. Resolves null when `signal` is aborted.
 */
export function waitForDone(sources: WaitSources, { follow, look, rechecks }: WaitSessions, ids: string[], { until, seconds, signal, caller }: WaitOptions): Promise<WaitResult | null> {
  const { setTimer, clearTimer } = sources;
  const targets = ids.map((id) => follow(id));
  let recheck = () => {};
  const service = createServiceCheck(sources, until, () => {
    recheck();
  });

  return new Promise<WaitResult | null>((resolve, reject) => {
    let timer: Timer | undefined = undefined;
    const release = (): void => {
      service.stop();
      clearTimer(timer);
      signal?.removeEventListener('abort', onAbort);
      rechecks.delete(afterEvent);
      for (const target of targets) target.release();
    };
    const ending = createEnding((isFinal) => checkWait(targets, { look, until, caller, service }, isFinal), release, { resolve, reject });
    recheck = () => {
      ending.endIf((result) => result.done.length > 0);
    };
    // What the service said before a session's new event is not what it does now.
    const afterEvent = (changedId?: string | null): void => {
      if (changedId) service.forget(changedId);
      recheck();
    };
    const onAbort = (): void => {
      ending.abort();
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort);
    rechecks.add(afterEvent);
    timer = setTimer(() => {
      ending.endIf(() => true, true);
    }, seconds * 1000);
    recheck();
  });
}
