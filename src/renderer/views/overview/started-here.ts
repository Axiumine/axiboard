// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which showSession the Session Overview takes as its own: a session resumed
// from the page, or started while it was open (not by a schedule or a phone,
// which ask nothing to be shown).
import { openSessions, pendingSessions } from '../../app/shell/state';

/** The terminals already taken: covered by another page, the Overview waits only for one it has not shown. */
const taken = new WeakSet<object>();

/**
 * Whether showSession(id) is for the page: `adopted` (resumed from it, taken
 * once), or a pending session whose terminal was made while it was open
 * (`bornHere`; plain terminals stay pending for good). `open`: the page is on
 * screen, not covered by another one.
 */
export function takeStartedHere(state: { adopted: Set<string>; bornHere: WeakSet<object> }, id: string, open: boolean): boolean {
  const entry = pendingSessions.has(id) ? openSessions.get(id) as object | undefined : undefined;
  const started = !!entry && state.bornHere.has(entry) && (open || !taken.has(entry));
  if (started) taken.add(entry);
  return state.adopted.delete(id) || started;
}
