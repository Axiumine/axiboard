// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { sessionState, type LiveState, type Session } from './model';

/**
 * Whether a row has its own Stop: a terminal that runs. A terminal has no
 * Archive, so Stop is there instead, as on the desktop; a session's Stop is in
 * its menu.
 */
export function stopsFromRow(session: Pick<Session, 'type'>, live: LiveState | undefined): boolean {
  return session.type === 'terminal' && sessionState(live) !== 'idle';
}
