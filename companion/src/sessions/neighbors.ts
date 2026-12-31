// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The open sessions as a ring a phone goes round: each keeps its place while it is open, whatever the lists sort by,
// so that "next" and "previous" undo each other.
import { useTwoPanes } from '@/layout/hinge';
import { sessionTitle, type Session } from '@/sessions/model';
import { ON_COMPUTER } from '@/shell/words';
import { useOpenSessions } from '@/split/useOpenSessions';

let ring: string[] = [];

/** The ring with what closed taken out and what opened at its end. */
export function keptOrder(before: readonly string[], open: readonly string[]): string[] {
  const now = new Set(open);
  const had = new Set(before);
  return [...before.filter((id) => now.has(id)), ...open.filter((id) => !had.has(id))];
}

/** The ring as it is now that `open` are the open ones. */
function turned(open: readonly string[]): string[] {
  ring = keptOrder(ring, open);
  return ring;
}

export type Neighbor = { session: Session; title: string; at: number };
export type Neighbors = { at: number; total: number; previous: Neighbor; next: Neighbor };

/** The open sessions on either side of this one; null on a wide screen, a computer, or with no other to go to. */
export function useNeighbors(sessionId: string): Neighbors | null {
  const twoPanes = useTwoPanes();
  const open = useOpenSessions();
  const byId = new Map(open.map((session) => [session.sessionId, session]));
  const order = turned([...byId.keys()]);
  const at = order.indexOf(sessionId);
  if (ON_COMPUTER || twoPanes || at < 0 || order.length < 2) return null;
  const beside = (step: number): Neighbor => {
    const place = (at + step + order.length) % order.length;
    const session = byId.get(order[place]!)!;
    return { session, title: sessionTitle(session), at: place + 1 };
  };
  return { at: at + 1, total: order.length, previous: beside(-1), next: beside(1) };
}
