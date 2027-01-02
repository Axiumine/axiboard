// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions that wait for each other in a circle (session-awaiting.ts): none of them would go on before its time is
// over, so their waits do not count.

import type { AwaitedThing } from '../../shared/src/remote/dto';
import { asksUser, type QuietSession } from './session-quiet';

interface OneWait {
  sessionId: string;
  for: readonly AwaitedThing[];
}

/** A session whose waits are for other sessions only, and that nothing else moves: not the user, nor its subagents. */
const mayBeStuck = (session: QuietSession | undefined): boolean => !!session && !session.exited && !asksUser(session) && !session._subagentsBusy;

/** Whether a session waits, through the others, for itself. */
function returnsToItself(id: string, waits: readonly OneWait[]): boolean {
  const reached = new Set([id]);
  let returns = false;
  for (const from of reached) {
    const next = waits.filter((wait) => wait.sessionId === from).flatMap((wait) => wait.for.filter((thing) => thing.kind === 'session').map(({ sessionId }) => sessionId));
    returns ||= next.includes(id);
    for (const one of next) reached.add(one);
  }
  return returns;
}

/**
 * All that may be stuck, less each that waits for one that is not, until no more goes. One that works stays when it has a
 * wait open: in the turn of most CLIs the call is all it does, and the session it waits for would hold it. One that only
 * waits for a session of a circle is not in it: it goes on once they have.
 */
export function circleOf(open: ReadonlyMap<string, QuietSession>, waits: readonly OneWait[]): Set<string> {
  const stuck = new Set(waits.map((wait) => wait.sessionId).filter((id) => mayBeStuck(open.get(id))));
  const goesOn = (wait: OneWait): boolean => stuck.has(wait.sessionId) && wait.for.some((thing) => thing.kind !== 'session' || !stuck.has(thing.sessionId));
  for (let free = waits.filter(goesOn); free.length; free = waits.filter(goesOn)) for (const { sessionId } of free) stuck.delete(sessionId);
  return new Set([...stuck].filter((id) => returnsToItself(id, waits)));
}
