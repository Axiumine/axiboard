// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { request } from '@/store/connection';

// The live terminals on screen. The computer sends a session's output once to
// a connection, whatever shows it here: two views of one session (its card and
// its page, or its own window beside the main one on DeX) share it, so only
// the last one that closes stops it. On a computer every window has a
// connection of its own, and shares nothing.

/** A view of a terminal: the id of its session, which can change once (a fork, a Codex session getting its real id). */
export type TerminalPlace = { readonly current: string };

const attached = new Set<TerminalPlace>();

const alsoElsewhere = (place: TerminalPlace) => [...attached].some((other) => other !== place && other.current === place.current);

/**
 * Asks for the output of the session at `place`, from `since` on. Beside
 * another view of it always from a replay, which both draw: what was missed
 * since a position would be written twice in the one that has it.
 */
export function attachTerminal(place: TerminalPlace, since: number | null): Promise<unknown> {
  const replay = since === null || alsoElsewhere(place);
  attached.add(place);
  return request('attach-terminal', replay ? [place.current] : [place.current, since]);
}

/** This view is gone: the output stops with the last one, and the computer has its size back when this one had `fitted` it. */
export function detachTerminal(place: TerminalPlace, fitted: boolean): void {
  attached.delete(place);
  if (!alsoElsewhere(place)) request('detach-terminal', [place.current]).catch(() => {});
  else if (fitted) request('unfit-terminal', [place.current]).catch(() => {});
}
