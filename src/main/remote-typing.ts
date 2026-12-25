// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired phone may type in a session that may see or use the screen of
// this computer: whoever writes to it would use that screen from afar. Escape
// alone passes, which can only interrupt or say no: the phone's Stop.

const ESCAPE = '\x1b';
/**
 * A key that follows Escape at once is another key for a terminal (Alt and that
 * key), and two of them open a menu in some CLIs: what comes sooner than this
 * after one does not pass. Every other key never does.
 */
const APART_MS = 1000;
const NOT_TYPED = 'This session may use the screen of the computer now, so from another device it can only be stopped, with Escape. Write to it at the computer.';
const JUST_STOPPED = 'Escape was sent to this session a moment ago. Wait a second before you send it again.';

/** Gives why something typed on a phone does not reach a session; null when it does. `now` never goes back, or a changed clock would hold a Stop. */
export function phoneTyping(isScreenOpenTo: (sessionId: string) => boolean, now: () => number = () => performance.now()): (sessionId: string, data: unknown) => string | null {
  const escapedAt = new Map<string, number>();
  return (sessionId, data) => {
    if (!isScreenOpenTo(sessionId)) return null;
    if (data !== ESCAPE) return NOT_TYPED;
    const at = now();
    if (at - (escapedAt.get(sessionId) ?? -Infinity) < APART_MS) return JUST_STOPPED;
    escapedAt.set(sessionId, at);
    return null;
  };
}
