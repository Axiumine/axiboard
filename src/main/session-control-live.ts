// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How Axiboard's tools (session-control.js) follow live sessions: the id a
// session has now, its state, and the calls that wait for it (session-control-wait.ts).
//
// Everything here is kept in memory only. After a restart the database and the
// live sessions have the current ids, and a session herdr-core kept running
// counts as having worked.

import { waitForDone } from './session-control-wait';
import type { FollowedSession, LiveSessionState, LiveSessionsOptions, Look, SessionStateName, WaitOptions } from './session-control-live-types';

export type { FollowedSession, LiveSessionState, SessionStateName };

const ID_CHANGES = new Set(['session-detected', 'session-forked']);
const WORK = new Set(['cli-busy-state', 'cli-subagent-state']);
const FOLLOWED = new Set([...ID_CHANGES, ...WORK, 'terminal-notification', 'process-exited', 'session-awaiting']);
const isId = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** What one that runs is doing. What waits for a session that waits for it in turn is idle: nothing else would open the circle. */
function doingOf({ attention, busy, subagents, awaiting, inCircle }: LiveSessionState, hasWorked: boolean): SessionStateName {
  if (attention) return 'waiting';
  if (busy || subagents) return 'working';
  if (awaiting && !inCircle) return 'awaiting';
  return hasWorked ? 'idle' : 'starting';
}

/** What has been seen of each session: whether it runs, and whether it has worked. */
function createWorkLog(liveState: LiveSessionsOptions['liveState']) {
  const started = new Set<string>(); // sessions this run started that have not ended
  const worked = new Set<string>(); // sessions seen at work that have not ended

  function isRunning(id: string): boolean {
    const session = liveState(id);
    return !!session && !session.exited;
  }

  /**
   * A session's state, and whether it has worked since it opened. Only one this
   * run started, or that still waits for its real id, can be yet to work: for
   * any other (one herdr-core kept, say) its first work may be long past, and
   * waiting for it would never end.
   */
  function look(id: string): Look {
    const session = liveState(id);
    if (!session) return { state: 'closed', hasWorked: true };
    if (session.exited) return { state: 'exited', hasWorked: true };
    const { awaiting } = session;
    if (session.busy || session.subagents || awaiting) worked.add(id);
    const hasWorked = worked.has(id) || !(started.has(id) || session.starting);
    return { state: doingOf(session, hasWorked), hasWorked, ...(awaiting && { awaiting }) };
  }

  return {
    isRunning,
    look,
    stateOf: (id: string): SessionStateName => look(id).state,
    started: (id: string): void => {
      if (isRunning(id)) started.add(id);
    },
    worked: (id: string): void => {
      worked.add(id);
    },
    /** What ended is forgotten: reopened, it is not one we started. */
    ended: (id: string): void => {
      started.delete(id);
      worked.delete(id);
    },
    /** What is kept by session id: a session that changes id keeps it. */
    known: [started, worked],
  };
}

/** The id each session has now, and the sessions the calls follow. */
function createSessionIds(liveState: LiveSessionsOptions['liveState'], known: Set<string>[]) {
  const newIds = new Map<string, string>(); // old id → the id its session has now, however many changes ago
  const followed = new Set<FollowedSession>(); // what `follow` returned and is not released yet

  /**
   * The id a session has now, given any id it had. An id that is live is never
   * an old one: the user may reopen a session under an id that another one
   * left. From then on the id is that session's, also once it closes.
   */
  function currentId(id: string): string {
    if (newIds.has(id) && liveState(id)) newIds.delete(id);
    return newIds.get(id) ?? id;
  }

  /**
   * Keep up with a session while a call runs: `id` is always its current one,
   * even if another session is opened under its old id in the meantime.
   */
  function follow(givenId: string): FollowedSession {
    const session: FollowedSession = {
      id: currentId(givenId),
      release: () => {
        followed.delete(session);
      },
    };
    followed.add(session);
    return session;
  }

  // Every old id leads straight to the current one and the current one leads
  // nowhere, so there are no chains to follow and no cycles.
  function changeId(from: string, to: unknown): void {
    if (!from || !isId(to) || from === to) return;
    for (const [oldId, id] of newIds) if (id === from) newIds.set(oldId, to);
    newIds.set(from, to);
    newIds.delete(to);
    for (const session of followed) if (session.id === from) session.id = to;
    for (const ids of known) if (ids.delete(from)) ids.add(to);
  }

  return { currentId, follow, changeId };
}

/**
 * `liveState(id)` is the session-states.js entry of a live session's current id, or null.
 * `agentState(id)` is what OpenCode's service says a session does: a promise of 'working',
 * 'waiting', 'idle', 'unknown' or null, or null at once for a session it does not cover.
 */
export function createLiveSessions({ liveState, agentState = () => null, setTimer = setTimeout, clearTimer = clearTimeout }: LiveSessionsOptions) {
  const rechecks = new Set<(changedId?: string | null) => void>(); // one function for each wait in progress, given the session an event is about
  const work = createWorkLog(liveState);
  const { currentId, follow, changeId } = createSessionIds(liveState, work.known);
  const sources = { liveState, agentState, setTimer, clearTimer };
  const waitFor = (ids: string[], options: WaitOptions) => waitForDone(sources, { follow, look: work.look, rechecks }, ids, options);

  /** Remember that this run started a session; returns its current id. It may have ended already. */
  function noteStarted(launchedId: string): string {
    const id = currentId(launchedId);
    work.started(id);
    return id;
  }

  /** Every event of the app (broadcast.js) comes through here; most are not about this. */
  function onEvent(channel: string, args: unknown[] = []): void {
    const [id, value] = args;
    if (!FOLLOWED.has(channel) || typeof id !== 'string') return;
    let current: string | null = null; // the session the event is about, for the waits; none for a change of ids
    if (ID_CHANGES.has(channel)) {
      changeId(id, value);
    } else {
      current = currentId(id);
      if (WORK.has(channel) && value) work.worked(current);
      // Sent under two ids for one session, and the old one may be another's by now.
      if (channel === 'process-exited' && !work.isRunning(current)) work.ended(current);
    }
    for (const recheck of [...rechecks]) recheck(current);
  }

  return { currentId, follow, isRunning: work.isRunning, noteStarted, stateOf: work.stateOf, waitFor, onEvent };
}
